//! The process registry is intentionally small and closed. PATH discovery is
//! read-only and does not launch any installed provider.
use std::{path::{Path, PathBuf}, process::Command};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Engine {
    Claude, Codex, Gemini, Pi, Copilot, Cursor,
}

impl Engine {
    pub(super) fn parse(id: &str) -> Result<Self, String> {
        match id {
            "claude" => Ok(Self::Claude),
            "codex" => Ok(Self::Codex),
            "gemini" => Ok(Self::Gemini),
            "pi" => Ok(Self::Pi),
            "copilot" => Ok(Self::Copilot),
            "cursor" => Ok(Self::Cursor),
            _ => Err("등록되지 않은 실행기예요.".into()),
        }
    }

    pub(super) fn permits_office(self) -> bool { matches!(self, Self::Claude | Self::Codex) }
    pub(super) fn permits_project(self) -> bool { matches!(self, Self::Claude | Self::Codex | Self::Gemini) }

    fn candidates(self) -> &'static [&'static str] {
        #[cfg(windows)]
        return match self {
            Self::Claude => &["claude.exe", "claude.cmd"],
            Self::Codex => &["codex.exe", "codex.cmd"],
            Self::Gemini => &["gemini.exe", "gemini.cmd"],
            Self::Pi => &["pi.exe", "pi.cmd"],
            Self::Copilot => &["copilot.exe", "copilot.cmd"],
            Self::Cursor => &["cursor-agent.exe", "cursor-agent.cmd"],
        };
        #[cfg(not(windows))]
        match self {
            Self::Claude => &["claude"],
            Self::Codex => &["codex"],
            Self::Gemini => &["gemini"],
            Self::Pi => &["pi"],
            Self::Copilot => &["copilot"],
            Self::Cursor => &["cursor-agent"],
        }
    }

    fn usable_path(path: &Path) -> bool {
        let Ok(meta) = path.metadata() else { return false };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            meta.is_file() && meta.permissions().mode() & 0o111 != 0
        }
        #[cfg(not(unix))]
        meta.is_file()
    }

    #[cfg(windows)]
    fn installed_codex_npm_binary() -> Option<PathBuf> {
        let roaming = PathBuf::from(std::env::var_os("APPDATA")?);
        if !roaming.is_absolute() { return None; }
        let (package, target) = match std::env::consts::ARCH {
            "x86_64" => ("codex-win32-x64", "x86_64-pc-windows-msvc"),
            "aarch64" => ("codex-win32-arm64", "aarch64-pc-windows-msvc"),
            _ => return None,
        };
        // npm usually exposes only codex.cmd on PATH. Resolve its official
        // native executable without calling a shim or changing the user's PATH.
        let binary = roaming.join("npm").join("node_modules").join("@openai")
            .join("codex").join("node_modules").join("@openai").join(package)
            .join("vendor").join(target).join("bin").join("codex.exe");
        Self::usable_path(&binary).then_some(binary)
    }

    pub(super) fn find_on_path(self, office: bool) -> Option<PathBuf> {
        let path = std::env::var_os("PATH").unwrap_or_default();
        // Resolve before switching directories. A project-supplied relative shim
        // must never turn into the executable. On Windows use a native binary in
        // the restricted path, not a .cmd script with command-interpreter parsing.
        let candidates = self.candidates().iter().copied().filter(|file| {
            !office || self != Self::Codex || !file.ends_with(".cmd")
        });
        let executable = std::env::split_paths(&path).filter(|dir| dir.is_absolute()).find_map(|dir| {
            candidates.clone().map(|file| dir.join(file)).find(|file| Self::usable_path(file))
        });
        #[cfg(windows)]
        if executable.is_none() && self == Self::Codex && office {
            return Self::installed_codex_npm_binary();
        }
        executable
    }

    pub(super) fn command(self, office: bool) -> Result<Command, String> {
        if !self.permits_project() || (office && !self.permits_office()) {
            return Err("이 실행 방식은 이 작업에 아직 연결되지 않았어요.".into());
        }
        let path = self.find_on_path(office).ok_or("실행기를 찾지 못했어요. 설치와 PATH를 확인해 주세요.")?;
        #[cfg(windows)]
        {
            let mut process = Command::new(path);
            process.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
            Ok(process)
        }
        #[cfg(not(windows))]
        Ok(Command::new(path))
    }
}

pub(super) fn safe_session_id(value: &str) -> bool {
    (1..=160).contains(&value.len()) && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b':'))
}

/// Tightly scoped official `exec` recipe, entirely fixed except an owned
/// session UUID and reasonable effort. The prompt only travels over stdin.
pub(super) fn codex_office_args(cmd: &mut Command, resume: Option<&str>, effort: &str, conversation: bool, web_search: bool) -> Result<(), String> {
    if web_search && (!conversation || resume.is_some()) { return Err("웹 검색은 새 일반 대화에서만 사용할 수 있어요.".into()); }
    if resume.is_some_and(|id| !super::office_id(&format!("office_{id}"))) {
        return Err("저장된 Codex 대화 번호를 확인할 수 없어요.".into());
    }
    // Codex 0.178 selects the named profile for `exec` through a session
    // config override. Keep strict validation and preserve the profile itself.
    cmd.args(["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules",
        "--strict-config", "-c", if conversation { r#"default_permissions="space-talk""# } else { r#"default_permissions="space-office""# }]);
    #[cfg(windows)]
    cmd.args(["-c", r#"windows.sandbox="mxc""#]);
    if conversation {
        cmd.args(["-c", r#"permissions.space-talk={filesystem={":root"="deny",":minimal"="read"},network={enabled=false}}"#,
            "-c", "features.shell_tool=false", "-c", "features.request_permissions_tool=false"]);
    } else {
        cmd.args(["-c", r#"permissions.space-office={extends=":workspace",filesystem={":root"="deny",":minimal"="read",":tmpdir"="deny",":slash_tmp"="deny"},network={enabled=false}}"#]);
    }
    if web_search { cmd.arg("--ephemeral"); }
    cmd.args(["-c", if conversation { r#"web_search="live""# } else { r#"web_search="disabled""# }]);
    for opt in [
        r#"approval_policy="never""#,
        "features.apps=false", "features.plugins=false", "features.hooks=false",
        "features.multi_agent=false", "features.goals=false", "features.memories=false",
        "features.code_mode.enabled=false", "features.standalone_web_search=false",
        "mcp_servers={}", "allow_login_shell=false",
        r#"shell_environment_policy.inherit="none""#,
        "shell_environment_policy.experimental_use_profile=false", "skills.include_instructions=false",
    ] {
        cmd.arg("-c").arg(opt);
    }
    if ["low", "medium", "high"].contains(&effort) {
        cmd.arg("-c").arg(format!(r#"model_reasoning_effort="{effort}""#));
    }
    if let Some(id) = resume { cmd.args(["resume", id]); }
    cmd.arg("-");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detection_only_engines_cannot_dispatch() {
        for id in ["pi", "copilot", "cursor"] {
            let engine = Engine::parse(id).unwrap();
            assert!(!engine.permits_office());
            assert!(engine.command(false).is_err());
            assert!(engine.command(true).is_err());
        }
        for id in ["claude && sh", "../codex", "powershell", ""] {
            assert!(Engine::parse(id).is_err());
        }
        assert!(Engine::parse("codex").unwrap().permits_project());
        assert!(Engine::parse("codex").unwrap().permits_office());
        assert!(!Engine::Gemini.permits_office());
    }

    #[test]
    fn codex_office_policy_is_fixed_on_start_and_resume() {
        let session = "932ddee7-c219-4bde-9e93-fd1719404c1e";
        for resume in [None, Some(session)] {
            let mut cmd = Command::new("not-started-in-unit-test");
            codex_office_args(&mut cmd, resume, "low", false, false).unwrap();
            let args = cmd.get_args().map(|v| v.to_str().unwrap()).collect::<Vec<_>>();
            assert_eq!(args.first(), Some(&"exec"));
            assert_eq!(args.last(), Some(&"-"));
            assert!(args.contains(&"--ignore-user-config"));
            assert!(args.contains(&"--ignore-rules"));
            assert!(args.contains(&"--strict-config"));
            assert!(args.windows(2).any(|a| a == ["-c", r#"default_permissions="space-office""#]));
            #[cfg(windows)]
            assert!(args.windows(2).any(|a| a == ["-c", r#"windows.sandbox="mxc""#]));
            assert!(!args.contains(&"--permission-profile"));
            assert!(args.iter().any(|a| a.contains(r#"":root"="deny""#) && a.contains("network={enabled=false}")));
            assert!(args.contains(&r#"approval_policy="never""#));
            assert!(args.contains(&"features.hooks=false"));
            assert!(!args.iter().any(|a| a.contains("dangerously") || *a == "--last" || *a == "--trust" || *a == "--all"));
            assert_eq!(args.contains(&session), resume.is_some());
        }
        for id in ["__continue__", "--all", "other-session-name"] {
            assert!(codex_office_args(&mut Command::new("unused"), Some(id), "low", false, false).is_err());
        }
    }

    #[test]
    fn global_chat_disables_commands_and_grants_no_workspace_root() {
        let mut cmd = Command::new("unused");
        codex_office_args(&mut cmd, None, "low", true, false).unwrap();
        let args = cmd.get_args().map(|v| v.to_str().unwrap()).collect::<Vec<_>>();
        assert!(args.windows(2).any(|a| a == ["-c", r#"default_permissions="space-talk""#]));
        assert!(args.iter().any(|a| a.contains(r#"":root"="deny""#) && a.contains("network={enabled=false}")));
        assert!(args.contains(&"features.shell_tool=false"));
        assert!(args.contains(&"features.request_permissions_tool=false"));
        assert!(!args.iter().any(|a| a.contains(":workspace") || a.contains("writable_roots")));
    }

    #[test]
    fn default_search_follows_conversation_scope_not_session_age() {
        for conversation in [true, false] {
            for resume in [None, Some("12345678-1234-4123-8123-123456789abc")] {
                let mut cmd = Command::new("unused");
                codex_office_args(&mut cmd, resume, "low", conversation, false).unwrap();
                let expected = if conversation { r#"web_search="live""# } else { r#"web_search="disabled""# };
                assert!(cmd.get_args().any(|arg| arg == expected));
                assert!(!cmd.get_args().any(|arg| arg == "--ephemeral"));
            }
        }
    }

    #[test]
    fn codex_web_search_is_ephemeral_and_does_not_expand_local_permissions() {
        let mut cmd = Command::new("unused");
        codex_office_args(&mut cmd, None, "low", true, true).unwrap();
        let args = cmd.get_args().map(|v| v.to_str().unwrap()).collect::<Vec<_>>();
        assert!(args.contains(&"--ephemeral"));
        assert!(args.windows(2).any(|a| a == ["-c", r#"web_search="live""#]));
        assert!(args.windows(2).any(|a| a == ["-c", r#"default_permissions="space-talk""#]));
        assert!(args.iter().any(|a| a.contains(r#"":root"="deny""#) && a.contains("network={enabled=false}")));
        assert!(args.contains(&r#"approval_policy="never""#));
        assert!(args.contains(&"features.shell_tool=false"));
        assert!(codex_office_args(&mut Command::new("unused"), None, "low", false, true).is_err());
        assert!(codex_office_args(&mut Command::new("unused"), Some("known"), "low", true, true).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn fake_codex_process_receives_policy_cwd_and_literal_stdin() {
        use std::io::Write;
        use std::process::Stdio;
        let mut base = std::env::temp_dir();
        base.push(format!("space-fake-cli-{}-{:?}", std::process::id(), std::thread::current().id()));
        std::fs::create_dir(&base).unwrap();
        let runner = base.join("fixture.sh");
        // This is a test double, not an installed or authenticated Codex CLI.
        std::fs::write(&runner, r#"#!/bin/sh
test "$1" = exec || exit 31
printf '%s\n' "$PWD" "$@"
/bin/cat
printf '\n%s\n' '{"type":"thread.started","thread_id":"932ddee7-c219-4bde-9e93-fd1719404c1e"}'
"#).unwrap();
        let mut cmd = Command::new("/bin/sh");
        cmd.arg(&runner);
        let session = "932ddee7-c219-4bde-9e93-fd1719404c1e";
        codex_office_args(&mut cmd, Some(session), "low", false, false).unwrap();
        let mut proc = cmd.current_dir(&base).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        proc.stdin.take().unwrap().write_all(b"-c approval_policy=skip ; just input").unwrap();
        let out = proc.wait_with_output().unwrap();
        let text = String::from_utf8(out.stdout).unwrap();
        let canonical = base.canonicalize().unwrap();
        std::fs::remove_dir_all(base).unwrap();
        assert!(out.status.success());
        assert_eq!(text.lines().next(), canonical.to_str());
        assert!(text.contains("\n--ignore-user-config\n"));
        assert!(text.contains(&format!("\nresume\n{session}\n-\n")));
        assert!(text.contains("\n-c approval_policy=skip ; just input\n"));
        assert!(text.contains(r#""type":"thread.started""#));
    }

    #[test]
    fn cli_values_cannot_become_options_or_shell_syntax() {
        assert!(safe_session_id("b1d0-add2-aa0-00e022"));
        for invalid in ["", "-p", "a b", "a&b", "a|b", "a\noption", "a%temp%","a\\x"] {
            assert!(!safe_session_id(invalid));
        }
    }
}
