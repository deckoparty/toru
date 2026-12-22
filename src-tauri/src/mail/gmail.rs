use super::{
    google_auth::{ClientConfig, Tokens},
    Header, Result, MAX_SIZE, MISSING,
};
use base64::{engine::general_purpose::URL_SAFE, Engine};
use futures_util::{stream, StreamExt, TryStreamExt};
use reqwest::{Client, RequestBuilder};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
const FAILED: &str = "Gmail 요청에 실패했어요. 네트워크와 Gmail API 설정을 확인하세요.";
const RECONNECT: &str = "Google 인증이 만료됐어요. 계정을 다시 연결하세요.";

async fn fetch<T: serde::de::DeserializeOwned>(req: RequestBuilder, token: &str) -> Result<T> {
    let response = req.bearer_auth(token).send().await.map_err(|_| FAILED)?;
    match response.status().as_u16() {
        401 => Err(RECONNECT),
        404 => Err(MISSING),
        200 => response.json().await.map_err(|_| FAILED),
        _ => Err(FAILED),
    }
}

#[derive(Deserialize)]
struct Profile {
    #[serde(rename = "emailAddress")]
    email: String,
}
#[derive(Deserialize)]
struct MessageId {
    id: String,
}
#[derive(Deserialize)]
struct List {
    #[serde(default)]
    messages: Vec<MessageId>,
}
#[derive(Deserialize)]
struct Field {
    name: String,
    value: String,
}
#[derive(Deserialize)]
struct Payload {
    #[serde(default)]
    headers: Vec<Field>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Labels {
    #[serde(default)]
    label_ids: Vec<String>,
}
impl Labels {
    fn seen(&self) -> bool {
        !self.label_ids.iter().any(|label| label == "UNREAD")
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    id: String,
    internal_date: String,
    payload: Payload,
    size_estimate: u64,
    #[serde(flatten)]
    labels: Labels,
}
impl Metadata {
    fn header(&self, uid: u32) -> Header {
        let field = |key: &str, fallback: &str| {
            self.payload
                .headers
                .iter()
                .find(|h| h.name.eq_ignore_ascii_case(key))
                .map(|h| h.value.as_str())
                .unwrap_or(fallback)
                .chars()
                .take(512)
                .collect()
        };
        Header {
            uid,
            sender: field("From", "보낸 사람 미상"),
            subject: field("Subject", "(제목 없음)"),
            date: self.internal_date.parse::<i64>().ok().map(|ms| ms / 1000),
            seen: self.labels.seen(),
        }
    }
}

pub(super) struct Gmail {
    config: ClientConfig,
    client: Client,
    tokens: Tokens,
    received: Instant,
    // Only handles from the latest snapshot can be used, never a URL or ID from the renderer.
    validity: u32,
    messages: Vec<Metadata>,
}
impl Gmail {
    pub(super) async fn connect(
        config: ClientConfig,
        client: Client,
        tokens: Tokens,
    ) -> Result<(String, Self)> {
        let profile: Profile =
            fetch(client.get(format!("{API}/profile")), &tokens.access_token).await?;
        Ok((
            profile.email,
            Self {
                config,
                client,
                tokens,
                received: Instant::now(),
                validity: 0,
                messages: vec![],
            },
        ))
    }
    async fn refresh(&mut self) -> Result<()> {
        if self.received.elapsed() + Duration::from_secs(60)
            < Duration::from_secs(self.tokens.expires_in)
        {
            return Ok(());
        }
        let refresh = self.tokens.refresh_token.as_deref().ok_or(RECONNECT)?;
        let mut next = self
            .config
            .exchange(
                &self.client,
                &[("grant_type", "refresh_token"), ("refresh_token", refresh)],
            )
            .await?;
        if next.refresh_token.is_none() {
            next.refresh_token = self.tokens.refresh_token.take();
        }
        self.tokens = next;
        self.received = Instant::now();
        Ok(())
    }
    pub(super) async fn run(&mut self, target: Option<(u32, u32, Option<bool>)>) -> Result<Value> {
        self.refresh().await?;
        let Some((validity, uid, seen)) = target else {
            return self.inbox().await;
        };
        if validity != self.validity || uid == 0 {
            return Err(MISSING);
        }
        let msg = self.messages.get((uid - 1) as usize).ok_or(MISSING)?;
        let url = format!("{API}/messages/{}", msg.id);
        if let Some(seen) = seen {
            let update = if seen {
                json!({"removeLabelIds":["UNREAD"]})
            } else {
                json!({"addLabelIds":["UNREAD"]})
            };
            let result: Labels = fetch(
                self.client.post(format!("{url}/modify")).json(&update),
                &self.tokens.access_token,
            )
            .await?;
            if result.seen() != seen {
                return Err(MISSING);
            }
            return Ok(Value::Null);
        }
        if msg.size_estimate > MAX_SIZE as u64 {
            return Err(super::TOO_LARGE);
        }
        #[derive(Deserialize)]
        struct Raw {
            raw: String,
        }
        let data: Raw = fetch(
            self.client
                .get(url)
                .query(&[("format", "raw"), ("fields", "raw")]),
            &self.tokens.access_token,
        )
        .await?;
        let bytes = URL_SAFE
            .decode(&data.raw)
            .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(&data.raw))
            .map_err(|_| FAILED)?;
        super::plain_body(&bytes).map(Value::String)
    }
    async fn inbox(&mut self) -> Result<Value> {
        let client = &self.client;
        let token = &self.tokens.access_token;
        let list: List = fetch(
            client
                .get(format!("{API}/messages"))
                .query(&[("labelIds", "INBOX"), ("maxResults", "50")]),
            token,
        )
        .await?;
        let messages: Vec<Metadata> = stream::iter(list.messages)
            .map(|item| async move {
                if item.id.is_empty() || !item.id.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(FAILED);
                }
                let req = client.get(format!("{API}/messages/{}", item.id)).query(&[
                    ("format", "metadata"),
                    ("metadataHeaders", "From"),
                    ("metadataHeaders", "Subject"),
                ]);
                let msg: Metadata = fetch(req, token).await?;
                if msg.id != item.id {
                    return Err(FAILED);
                }
                Ok(msg)
            })
            .buffered(6)
            .try_collect()
            .await?;
        let headers: Vec<_> = messages
            .iter()
            .enumerate()
            .map(|(i, m)| m.header(i as u32 + 1))
            .collect();
        self.messages = messages;
        self.validity = self.validity.checked_add(1).ok_or(RECONNECT)?;
        Ok(json!({"validity":self.validity,"messages":headers}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metadata_maps_unread_timestamp_and_fields() {
        let msg: Metadata = serde_json::from_value(json!({"id":"a1", "internalDate":"1712345000123", "sizeEstimate":42,
            "payload":{"headers":[{"name":"from","value":"sender@example.com"},{"name":"Subject","value":"회의"}]},
            "labelIds":["INBOX","UNREAD"]})).unwrap();
        let h = msg.header(3);
        assert_eq!((h.date, h.seen, h.uid), (Some(1712345000), false, 3));
        assert_eq!(h.subject, "회의");
        assert_eq!(h.sender, "sender@example.com");
    }
}
