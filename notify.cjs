const fs = require("node:fs");
const read = path => JSON.parse(fs.readFileSync(path, "utf8"));

function pending(config) {
  const messages = [];
  const prefs = JSON.parse(process.env.MOVIE_WATCHES || "null");
  function queue(path, state, record, flag, data) {
    messages.push({data, markSent() {
      record[flag] = true;
      fs.writeFileSync(path + ".tmp", JSON.stringify(state, null, 2) + "\n");
      fs.renameSync(path + ".tmp", path);
    }});
  }
  const legacyPath = "docs/status.json";
  const legacy = read(legacyPath);
  if (prefs?.legacy !== false && legacy.ok) {
    for (const day of legacy.current_dates || []) {
      const entry = legacy.dates[day];
      if (entry && !entry.baseline && !entry.push_sent && Date.parse(entry.first_seen) >= Date.parse(config.since)) {
        queue(legacyPath, legacy, entry, "push_sent", {day, times: entry.times});
      }
    }
  }
  if (!prefs) return messages;
  const path = "docs/watch-status.json";
  const state = read(path);
  if (state.revision !== prefs.revision) return messages;
  for (const rule of prefs.rules) {
    const entry = state.rules[rule.id];
    if (!entry?.ok) continue;
    for (const [day, times] of Object.entries(entry.current)) {
      const record = entry.seen[day];
      if (!record.sent && Date.parse(record.first) >= Date.parse(config.since)) {
        queue(path, state, record, "sent", {day, times, rule:rule.id, movie:rule.movieName, cinema:rule.cinemaName, format:rule.format});
      }
    }
  }
  return messages;
}

async function main() {
  if (!process.env.PHONE_PUSH) return;
  const config = JSON.parse(process.env.PHONE_PUSH);
  if (!Number.isFinite(Date.parse(config.since))) throw Error("Invalid registration time");
  const messages = pending(config);
  if (!messages.length) return;
  if (!process.argv.includes("--send")) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "send=yes\n");
    return;
  }
  const push = require("web-push");
  push.setVapidDetails("https://github.com/xnsbr1/gwanggyo-screenx-watch", config.publicKey, config.privateKey);
  for (const message of messages) {
    await push.sendNotification(config.subscription, JSON.stringify(message.data), {TTL:3600});
    message.markSent();
  }
}
if (require.main === module) main().catch(() => {
  console.error("휴대폰 알림 전송 실패. 구독 상태를 확인하세요.");
  process.exitCode = 1;
});
module.exports = {pending};
