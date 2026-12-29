// 나나 노션 적재 도구
// - 요약한 메일 목록(JSON 파일)을 노션 「메일 요약」 데이터베이스에 새 항목으로 추가합니다.
// - 이미 같은 제목·같은 받은 시각(분 단위)의 항목이 있으면 중복으로 보고 건너뜁니다.
// - 기존 항목은 수정·삭제하지 않습니다. 토큰과 데이터베이스 ID는 출력하지 않습니다.
//
// 사용법: node notion_upload.js <목록.json>
//
// 목록.json 형식 (배열):
//   [{ "cat": "긴급|중요|안내|참고|기타", "title": "말머리 없는 제목",
//      "date": "2026-12-21T10:00:00+09:00", "sender": "회사 이름 직함", "summary": "마감, 요청 사항 등" }]

const fs = require("fs");
const path = require("path");

const ENV_PATH = path.join(__dirname, "..", "..", "config", "email.env");
const CATS = ["긴급", "중요", "안내", "참고", "기타"];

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
const DB = env.NOTION_DATABASE_ID;
const H = { Authorization: "Bearer " + env.NOTION_TOKEN, "Notion-Version": "2022-06-28", "Content-Type": "application/json" };
const clean = (s) => String(s).split(DB).join("[DB ID]").split(env.NOTION_TOKEN).join("[토큰]");
const rt = (s) => [{ type: "text", text: { content: String(s).slice(0, 1990) } }];
const key = (title, date) => title + "|" + String(date || "").slice(0, 16);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, p, body) {
  const r = await fetch("https://api.notion.com/v1/" + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.ok, status: r.status, j: await r.json() };
}

async function allPages() {
  const pages = [];
  let cursor;
  do {
    const r = await api("POST", `databases/${DB}/query`, { page_size: 100, start_cursor: cursor });
    if (!r.ok) throw new Error("노션 조회 실패 " + r.status + " " + clean(r.j.message));
    pages.push(...r.j.results);
    cursor = r.j.has_more ? r.j.next_cursor : undefined;
  } while (cursor);
  return pages;
}

(async () => {
  const items = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).sort((a, b) => a.date.localeCompare(b.date));
  const bad = items.filter((it) => !CATS.includes(it.cat) || !it.title || !it.date);
  if (bad.length) {
    console.log("목록 형식 오류:", bad.map((b) => b.title || "(제목 없음)").join(", "));
    process.exit(1);
  }
  const have = new Set(
    (await allPages()).map((p) => key(p.properties["제목"].title.map((x) => x.plain_text).join(""), p.properties["날짜"].date && p.properties["날짜"].date.start))
  );
  let ok = 0, skip = 0, fail = 0;
  for (const it of items) {
    if (have.has(key(it.title, it.date))) {
      skip++;
      console.log("중복이라 건너뜀 |", it.title);
      continue;
    }
    const r = await api("POST", "pages", {
      parent: { database_id: DB },
      properties: {
        "분류": { select: { name: it.cat } },
        "제목": { title: rt(it.title) },
        "날짜": { date: { start: it.date } },
        "발신자": { rich_text: rt(it.sender || "") },
        "내용 요약": { rich_text: rt(it.summary || "") },
      },
    });
    if (r.ok) ok++;
    else fail++;
    console.log(r.ok ? "기록 성공" : "기록 실패 " + r.status + " " + clean(r.j.message), "|", it.cat, "|", it.date.slice(5, 16).replace("T", " "), "|", it.title);
    await wait(350);
  }
  const after = await allPages();
  const keys = after.map((p) => key(p.properties["제목"].title.map((x) => x.plain_text).join(""), p.properties["날짜"].date && p.properties["날짜"].date.start));
  const dup = keys.length - new Set(keys).size;
  console.log(`결과: 새로 기록 ${ok} / 중복 건너뜀 ${skip} / 실패 ${fail} | 노션 전체 ${after.length}건, 중복 항목 ${dup}건`);
})().catch((e) => {
  console.log("오류:", clean(e.message));
  process.exit(1);
});
