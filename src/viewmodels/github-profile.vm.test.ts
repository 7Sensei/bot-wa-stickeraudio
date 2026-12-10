import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GitHubProfileViewModel,
  normalizeGitHubUsername,
} from './github-profile.vm.js';

const profile = {
  login: 'octocat',
  name: 'The Octocat',
  bio: 'GitHub mascot',
  company: '@github',
  location: 'San Francisco',
  blog: 'https://github.blog',
  public_repos: 8,
  public_gists: 2,
  followers: 100,
  following: 5,
  created_at: '2011-01-25T18:44:36Z',
  html_url: 'https://github.com/octocat',
};

test('GitHub username parser accepts usernames and profile URLs but rejects invalid names', () => {
  assert.equal(normalizeGitHubUsername('octocat'), 'octocat');
  assert.equal(normalizeGitHubUsername('https://github.com/octocat/'), 'octocat');
  assert.equal(normalizeGitHubUsername('-invalid-'), null);
  assert.equal(normalizeGitHubUsername('two--hyphens'), null);
});

test('GitHub profile command formats public profile fields from the official API', async () => {
  const viewModel = new GitHubProfileViewModel(async () =>
    new Response(JSON.stringify(profile), { status: 200 })
  );

  const result = await viewModel.getProfile('octocat');
  assert.match(result, /The Octocat/);
  assert.match(result, /Repositori publik: 8/);
  assert.match(result, /https:\/\/github\.com\/octocat/);
});

test('GitHub profile command handles missing users and surfaces API failures', async () => {
  const missingUser = new GitHubProfileViewModel(async () => new Response(null, { status: 404 }));
  assert.match(await missingUser.getProfile('not-a-user'), /tidak ditemukan/);

  const unavailableApi = new GitHubProfileViewModel(async () => new Response(null, { status: 503 }));
  await assert.rejects(() => unavailableApi.getProfile('octocat'), /HTTP 503/);
});
