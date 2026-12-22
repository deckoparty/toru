import { describe, expect, it } from 'vitest';
import { connectGoogle, googleMode, dragGoogleLogin, briefText, filterInbox, highlights, mail, mailIntent } from './mail';

describe('mail commands', () => {
  it('opens local mail filters without consuming unrelated work', () => {
    expect(mailIntent('안 읽은 메일 보여줘')).toEqual({ filter: 'unread', query: '' });
    expect(mailIntent('답장이 필요한 메일 정리해 줘')?.filter).toBe('action');
    expect(mailIntent('받은 메일함 열어 줘')?.filter).toBe('all');
    expect(mailIntent('/메일 지우 시안')).toEqual({ filter: 'all', query: '지우 시안' });
    expect(mailIntent('메일 보내기 기능을 고쳐줘')).toBeUndefined();
    expect(mailIntent('메일 삭제해줘')).toBeUndefined();
  });
  it('matches all search words across sender and subject and intersects filters', () => {
    const first = { uid: 7, subject: '회신 요청', sender: 'Ada', seen: true, date: null };
    const second = { ...first, uid: 8, subject: '견적서', seen: false };
    expect(filterInbox([first, second], 'all', 'ADA 회신')).toEqual([first]);
    expect(filterInbox([first, second], 'unread', '요청')).toEqual([]);
    expect(filterInbox([first, second], 'action', '')).toEqual([first]);
  });
  it('extracts requests, excludes quoted lines and limits Claude input by code point', () => {
    expect(highlights('안녕하세요.\n월요일까지 회신 부탁해요.\n> 기한은 일요일')).toEqual(['월요일까지 회신 부탁해요.']);
    const text = '가'.repeat(11999) + '𠮷';
    expect(briefText(text + 'not included')).toBe(text);
  });
  it('offers the same one-use address to browser tabs and address bars', () => {
    const formats = new Map<string, string>();
    const drag: Pick<DataTransfer, 'effectAllowed' | 'setData'> = {
      effectAllowed: 'none', setData: (type, value) => formats.set(type, value),
    };
    const link = 'http://127.0.0.1:45431/start/' + 'a'.repeat(43);
    dragGoogleLogin(drag, link);
    expect(drag.effectAllowed).toBe('copyLink');
    expect(Object.fromEntries(formats)).toEqual({ 'text/uri-list': link, 'text/plain': link });
  });
  it('never connects or sends to Claude in the browser preview', async () => {
    await expect(googleMode()).rejects.toThrow('데스크톱');
    for (const mode of ['direct', 'file'] as const) {
      await expect(connectGoogle(new AbortController().signal, () => {}, mode)).rejects.toThrow('데스크톱');
    }
    await expect(mail.connectICloud('preview@icloud.com', '')).rejects.toThrow('데스크톱');
    await expect(mail.connectICloud('preview@gmail.com', '')).rejects.toThrow('Google 로그인');
    await expect(mail.brief('example')).rejects.toThrow('데스크톱');
  });
  it('leaves unread status intact until explicit changes', async () => {
    const { messages } = await mail.inbox(0);
    const item = messages[0];
    await mail.body(0, 1, item.uid);
    expect((await mail.inbox(0)).messages[0].seen).toBe(item.seen);
    await mail.mark(0, 1, item.uid, !item.seen);
    expect((await mail.inbox(0)).messages[0].seen).toBe(!item.seen);
    await mail.mark(0, 1, item.uid, item.seen);
  });
});
