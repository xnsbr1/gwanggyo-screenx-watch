const fs = require('node:fs');
const statePath = 'docs/status.json';

async function main() {
  if (!process.env.PHONE_PUSH) return;
  const config = JSON.parse(process.env.PHONE_PUSH);
  const state = JSON.parse(fs.readFileSync(statePath));
  const since = Date.parse(config.since);
  if (!Number.isFinite(since)) throw Error('Invalid subscription setup date');
  const dates = Object.entries(state.dates).filter(([day, entry]) =>
    !entry.baseline && !entry.push_sent && Date.parse(entry.first_seen) >= since &&
    state.ok && state.current_dates?.includes(day));
  if (!dates.length) return;
  if (!process.argv.includes('--send')) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, 'send=yes\n');
    return;
  }
  const push = require('web-push');
  push.setVapidDetails('https://github.com/xnsbr1/gwanggyo-screenx-watch', config.publicKey, config.privateKey);
  for (const [day, entry] of dates) {
    await push.sendNotification(config.subscription, JSON.stringify({day, times:entry.times}), {TTL:3600});
    entry.push_sent = true;
    fs.writeFileSync(statePath, JSON.stringify(state,null,2)+'\n');
  }
}
main().catch(() => {console.error('Could not prepare or send phone notification. Check the repository secret and subscription.');process.exitCode=1;});
