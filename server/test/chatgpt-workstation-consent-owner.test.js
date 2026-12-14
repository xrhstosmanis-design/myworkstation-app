import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {consentPage} from '../src/integrations/chatgpt-workstation/consent-page.js';

function fixture({loginDenied = false, deferContext = false, deferConsent = false} = {}) {
  const html = consentPage({requestId: 'fixture-request', csrf: 'fixture-csrf', nonce: 'fixture-nonce'});
  const dom = new JSDOM(html, {url: 'https://mws.example.invalid/chatgpt-workstation/oauth/authorize', runScripts: 'outside-only'});
  const {window} = dom, calls = []; let release;
  const pending = new Promise(resolve => {release = resolve;});
  const user = companyId => ({role: 'OWNER', fullName: 'Owner Fixture', company: {id: companyId, name: companyId === 'home' ? 'Home' : 'Target'}});
  window.localStorage.setItem('token', 'fixture-other-browser-session');
  window.fetch = async (path, options) => {
    calls.push({path, ...options});
    const response = (data, ok = true) => ({ok, json: async () => data});
    if (path === '/api/auth/login') return response(loginDenied ? {error: 'rejected'} : {token: 'fixture-owner-home', user: user('home')}, !loginDenied);
    if (path === '/api/auth/owner-companies') return response({companies: [{id: 'home', name: 'Home'}, {id: 'target', name: 'Target'}], currentCompanyId: 'home'});
    if (path === '/api/auth/owner-companies/select') return response({token: 'fixture-owner-target', user: user('target')});
    if (path === '/chatgpt-workstation/oauth/context') {if (deferContext) await pending; return response({displayName: 'Owner Fixture', access: 'OWNER_NATIVE_RIGHTS'});}
    if (path === '/chatgpt-workstation/oauth/consent') {if (deferConsent) await pending; return response({redirect: window.location.href.split('#')[0] + '#connected'});}
    throw Error('Unexpected request: ' + path);
  };
  window.eval(window.document.querySelector('script').textContent);
  const element = id => window.document.getElementById(id);
  const login = async () => {
    element('owner-mode').click(); element('owner-email').value = 'owner@example.invalid'; element('owner-password').value = 'fixture-password';
    await element('owner-form').onsubmit({preventDefault() {}});
  };
  return {dom, window, calls, element, login, release};
}
test('Owner login/company choice use canonical native routes and private page tokens without replacing another browser session', async () => {
  const f = fixture();
  try {
    await f.login(); assert.equal(f.element('owner-password').value, '');
    assert.equal(f.element('owner-company-panel').hidden, false); assert.equal(f.element('owner-company').value, 'home');
    f.element('owner-company').value = 'target'; await f.element('owner-company').onchange();
    await f.element('check').onclick(); assert.equal(f.element('allow').disabled, false);
    await f.element('allow').onclick(); assert.equal(f.window.location.hash, '#connected');
    assert.equal(f.window.localStorage.getItem('token'), 'fixture-other-browser-session');
    const login = f.calls.find(c => c.path === '/api/auth/login'); assert.equal(JSON.parse(login.body).email, 'owner@example.invalid');
    assert.equal(login.headers.Authorization, undefined);
    assert.equal(f.calls.find(c => c.path === '/api/auth/owner-companies/select').headers.Authorization, 'Bearer fixture-owner-home');
    assert.ok(f.calls.filter(c => c.path.startsWith('/chatgpt-workstation/')).every(c => c.headers.Authorization === 'Bearer fixture-owner-target'));
    assert.ok(f.calls.every(c => c.path.startsWith('/api/auth/') || c.path.startsWith('/chatgpt-workstation/')));
  } finally {f.window.close();}
});
test('failed Owner login never falls back to another user already signed into BackOffice', async () => {
  const f = fixture({loginDenied: true});
  try {
    await f.login(); await f.element('check').onclick();
    assert.equal(f.element('allow').disabled, true); assert.equal(f.element('owner-password').value, '');
    assert.ok(!f.calls.some(c => c.path === '/chatgpt-workstation/oauth/context'));
    assert.equal(f.window.localStorage.getItem('token'), 'fixture-other-browser-session');
  } finally {f.window.close();}
});
test('an old company account-check response cannot enable consent after a native company change', async () => {
  const f = fixture({deferContext: true});
  try {
    await f.login(); const check = f.element('check').onclick();
    f.element('owner-company').value = 'target'; await f.element('owner-company').onchange();
    f.release(); await check;
    assert.equal(f.element('allow').disabled, true); assert.match(f.element('message').textContent, /άλλαξε/);
  } finally {f.window.close();}
});
test('changing the shared native account after check withholds consent instead of linking a different user', async () => {
  const f = fixture();
  try {
    await f.element('check').onclick(); assert.equal(f.element('allow').disabled, false);
    f.window.localStorage.setItem('token', 'fixture-new-browser-session');
    await f.element('allow').onclick();
    assert.equal(f.element('allow').disabled, true); assert.ok(!f.calls.some(c => c.path === '/chatgpt-workstation/oauth/consent'));
  } finally {f.window.close();}
});
test('a late consent callback cannot link an account after the shared browser identity changed', async () => {
  const f = fixture({deferConsent: true});
  try {
    await f.element('check').onclick(); const consent = f.element('allow').onclick();
    f.window.localStorage.setItem('token', 'fixture-new-browser-session'); f.release(); await consent;
    assert.equal(f.window.location.hash, ''); assert.equal(f.element('allow').disabled, true);
  } finally {f.window.close();}
});
