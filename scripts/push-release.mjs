import { execFileSync } from 'node:child_process';
import { readRelease, assertNewerVersion, releaseRepository } from './release-policy.mjs';

// Only this explicit command publishes a tag. Ordinary source pushes never release.
if (!process.argv.includes('--confirm'))
  throw new Error('仅在用户明确要求推送版本更新后执行：pnpm release:push --confirm');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { version, notes, tag } = await readRelease();
if (git('branch', '--show-current') !== 'main')
  throw new Error('请先将待发布内容合并到 main。');
if (git('status', '--porcelain'))
  throw new Error('请先审核并提交待发布改动、版本号和更新说明，再推送版本。');
if (!/^(https:\/\/github\.com\/|git@github\.com:)ThereisnoholidayonFriday\/twin-stars-studio(?:\.git)?$/.test(git('remote', 'get-url', '--push', 'origin')))
  throw new Error('origin 必须指向 Twin Stars Studio 源码仓库。');
const response = await fetch(`https://api.github.com/repos/${releaseRepository}/releases/latest`, {
  headers: { Accept: 'application/vnd.github+json', ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) }, signal: AbortSignal.timeout(30000),
});
if (response.ok) assertNewerVersion(version, (await response.json()).tag_name);
else if (response.status !== 404) throw new Error(`检查线上版本失败：HTTP ${response.status}`);
if (git('tag', '--list', tag)) throw new Error(`${tag} 已存在，请核对版本及发布结果，不要覆盖标签。`);
if (git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) throw new Error(`${tag} 已推送，请检查 GitHub Actions。`);
console.log(`即将发布 ${tag}\n\n${notes}\n`);
git('tag', '-a', tag, '-m', `Twin Stars Studio ${version}`);
try {
  // Atomic push keeps the reviewed source and release trigger together; never force-push.
  git('push', '--atomic', 'origin', 'HEAD:refs/heads/main', `refs/tags/${tag}`);
} catch (error) {
  console.error(`推送未确认成功，本地标签 ${tag} 已保留。请核对远端标签和 Actions，勿盲目重发。`);
  throw error;
}
console.log('版本已提交构建；测试、打包及校验通过后自动公开。');
console.log('https://github.com/ThereisnoholidayonFriday/twin-stars-studio/actions/workflows/windows-release.yml');
