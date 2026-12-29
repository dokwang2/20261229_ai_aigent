// 나나 메일 수집 도구 (읽기 전용)
// - 네이버·구글 메일함을 읽기 전용(EXAMINE)으로 열어 '읽음' 표시를 바꾸지 않습니다.
// - 계정 정보(이메일 주소, 비밀번호)는 출력하지 않습니다. 본문 속 내 메일 주소는 [내 메일 주소]로 가립니다.
// - 같은 메일(Message-ID 기준)이 여러 메일함·계정에 있으면 한 번만 출력합니다.
//
// 사용법:
//   node fetch_mail.js                         오늘(한국 시간) 받은 메일
//   node fetch_mail.js 2026-12-18 2026-12-21   기간 지정 (시작일 00:00 ~ 종료일 24:00)
//   node fetch_mail.js 2026-12-21T14:00 2026-12-22T09:00   시각까지 지정 (한국 시간)
//   node fetch_mail.js --since-last            마지막 수집 시각 이후 ~ 지금(실행 시점)까지
//   node fetch_mail.js --mark=<ISO 시각>       마지막 수집 시각을 기록 (노션 적재가 끝난 뒤에만 실행)
//   옵션: --body=1600 (본문 글자 수, 기본 1600)  --accounts=NAVER,GOOGLE (기본 둘 다)
//
// 출력: JSON 한 줄씩 (account, box, at, from, subject, attachments, body)
//   --since-last 일 때 첫 줄에 until(이번 수집 끝 시각)이 있으며, 적재 후 --mark 에 그대로 넘깁니다.

const fs = require("fs");
const path = require("path");
const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");

const ENV_PATH = path.join(__dirname, "..", "..", "config", "email.env");
const STATE_PATH = path.join(__dirname, "..", "..", "config", "last_fetch.json");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
const kst = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

// --mark: 마지막 수집 시각만 기록하고 끝냄
const mark = opt("mark");
if (mark) {
  const ms = Date.parse(mark);
  if (isNaN(ms)) {
    console.log("오류: --mark 시각 형식이 잘못되었습니다.");
    process.exit(1);
  }
  fs.writeFileSync(STATE_PATH, JSON.stringify({ last_until: new Date(ms).toISOString() }, null, 2));
  console.log("마지막 수집 시각 기록:", kst(ms));
  process.exit(0);
}

const sinceLast = args.includes("--since-last");
const dates = args.filter((x) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(x));
const todayKst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
// 날짜만 주면 시작은 00:00, 끝은 그날 23:59:59 / 시각까지 주면 시작은 그 분의 0초, 끝은 그 분의 59초 (한국 시간)
const toMs = (s, isEnd) =>
  s.includes("T")
    ? Date.parse(s + ":00+09:00") + (isEnd ? 60e3 - 1 : 0)
    : Date.parse(s + "T00:00:00+09:00") + (isEnd ? 24 * 3600e3 - 1 : 0);
let startMs, endMs, firstRun = false;
if (sinceLast) {
  // 시작: 마지막 수집 끝 시각(제외). 기록이 없으면 어제 00:00부터 (노션 도구가 중복을 건너뜀)
  let last;
  try { last = Date.parse(JSON.parse(fs.readFileSync(STATE_PATH, "utf8")).last_until); } catch (e) {}
  if (!last || isNaN(last)) {
    firstRun = true;
    last = Date.parse(todayKst + "T00:00:00+09:00") - 24 * 3600e3;
  }
  startMs = last;
  endMs = Date.now();
} else {
  const s = dates[0] || todayKst;
  const e = dates[1] || s.slice(0, 10);
  startMs = toMs(s, false) - 1; // 시작 시각 포함
  endMs = Math.min(Date.now(), toMs(e, true)); // 끝 시각 포함 (미래는 지금까지만)
}
const BODY_LEN = Number(opt("body", 1600));
const ACCOUNTS = opt("accounts", "NAVER,GOOGLE").split(",");

// 메일함 중 받은 메일이 아닌 곳은 제외
const SKIP_NAMES = ["Sent Messages", "Drafts", "Deleted Messages", "내게쓴메일함"];
const SKIP_USE = ["\\All", "\\Sent", "\\Drafts", "\\Trash", "\\Flagged", "\\Important"];

function readEnv(file) {
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

const env = readEnv(ENV_PATH);
const seen = new Set();
const out = (o) => console.log(JSON.stringify(o));

async function fetchAccount(prefix) {
  const user = env[`${prefix}_EMAIL`];
  const pass = env[`${prefix}_PASSWORD`];
  const host = env[`${prefix}_IMAP_SERVER`] || (prefix === "GOOGLE" ? "imap.gmail.com" : "");
  const mask = (s) => String(s || "").split(user).join("[내 메일 주소]");
  if (!user || !pass || !host) {
    out({ account: prefix, error: "설정 누락 (이메일/비밀번호/서버 중 비어 있는 항목)" });
    return;
  }
  const client = new ImapFlow({ host, port: 993, secure: true, auth: { user, pass }, logger: false });
  try {
    await client.connect();
  } catch (e) {
    out({ account: prefix, error: "로그인 실패: " + mask(e.responseText || e.message) });
    return;
  }
  try {
    for (const box of await client.list()) {
      if (box.flags && box.flags.has("\\Noselect")) continue;
      if (SKIP_NAMES.includes(box.path) || SKIP_USE.includes(box.specialUse)) continue;
      const lock = await client.getMailboxLock(box.path, { readOnly: true });
      try {
        // IMAP 검색은 날짜 단위라 하루 앞당겨 넓게 찾고, 아래에서 시각으로 정확히 거름
        const uids = await client.search({ since: new Date(startMs - 24 * 3600e3) }, { uid: true });
        if (!uids || !uids.length) continue;
        for await (const msg of client.fetch(uids, { source: true, internalDate: true }, { uid: true })) {
          const t = msg.internalDate.getTime();
          if (t <= startMs || t > endMs) continue;
          const at = kst(t).slice(0, 16);
          const p = await simpleParser(msg.source);
          const id = p.messageId || at + (p.subject || "");
          if (seen.has(id)) continue;
          seen.add(id);
          const text = (p.text || (p.html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
          out({
            account: prefix,
            box: box.path,
            at,
            from: mask(p.from ? p.from.text : ""),
            subject: mask(p.subject || "(제목 없음)"),
            attachments: (p.attachments || []).map((a) => a.filename).filter(Boolean),
            body: mask(text.slice(0, BODY_LEN)) + (text.length > BODY_LEN ? " …(이하 생략)" : ""),
          });
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

(async () => {
  if (endMs <= startMs) {
    out({ range: `${kst(startMs)} 이후 ~ ${kst(endMs)}`, accounts: ACCOUNTS, until: null, note: "수집할 새 구간이 없음 (이미 수집 완료)" });
    return;
  }
  out({
    range: `${kst(startMs)} 이후 ~ ${kst(endMs)}`,
    accounts: ACCOUNTS,
    until: sinceLast ? new Date(endMs).toISOString() : undefined,
    first_run: firstRun || undefined,
  });
  for (const a of ACCOUNTS) await fetchAccount(a.trim());
})();
