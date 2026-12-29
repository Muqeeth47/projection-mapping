/**
 * LAB PLUGS: switch a real smart plug from the wall.
 *
 * This is the first thing @buildwbrendan built: touch the outline around a real lamp and the
 * real lamp turns on. It works with plugs and relays that take a plain web address on your
 * home network, with no cloud account in between:
 *
 *   shelly1   Shelly 1, Plug, Plug S (first generation)   http://<address>/relay/0?turn=on
 *   shelly2   Shelly Plus and Pro (second generation)     http://<address>/rpc/Switch.Set?id=0&on=true
 *   tasmota   anything flashed with Tasmota               http://<address>/cm?cmnd=Power%20On
 *   custom    any device or home hub: you give the two addresses yourself
 *
 * A plug is stored on its outline as { kind, host, onUrl, offUrl, mode, seconds }.
 *   mode 'toggle'   every touch flips it
 *   mode 'timed'    a touch turns it on, and it goes off `seconds` after the last touch
 *
 * Two limits that come from the browser, not from this code:
 *   - A page served over https may not call a plain http address on your network. Open the lab
 *     from http://localhost (python -m http.server) to use plugs. `canReach()` reports this.
 *   - The plug's answer cannot be read (it sends no cross-origin permission), so a send is
 *     reported as "sent", not "confirmed". A plug that is switched off at the wall or on
 *     another network shows up as a failed send.
 *
 * The address builder is pure and is unit tested in Node.
 */
(function (root) {
  'use strict';

  const KINDS = {
    shelly1: { label: 'Shelly (first generation)', needsHost: true },
    shelly2: { label: 'Shelly Plus or Pro', needsHost: true },
    tasmota: { label: 'Tasmota', needsHost: true },
    custom: { label: 'Other: my own addresses', needsHost: false }
  };

  /** "192.168.1.40", "plug.local:8080" or "http://192.168.1.40/" all become "http://192.168.1.40". */
  function baseOf(host) {
    let h = String(host || '').trim();
    if (!h) return null;
    if (!/^https?:\/\//i.test(h)) h = 'http://' + h;
    try {
      const u = new URL(h);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.protocol + '//' + u.host;
    } catch (e) { return null; }
  }

  function safeUrl(text) {
    try {
      const u = new URL(String(text || '').trim());
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
    } catch (e) { return null; }
  }

  /** The address to call for 'on', 'off' or 'toggle'. Null when the plug is not fully set up. */
  function urlFor(plug, action) {
    if (!plug || !KINDS[plug.kind] || !['on', 'off', 'toggle'].includes(action)) return null;
    if (plug.kind === 'custom') return action === 'toggle' ? null : safeUrl(action === 'on' ? plug.onUrl : plug.offUrl);
    const base = baseOf(plug.host);
    if (!base) return null;
    if (plug.kind === 'shelly1') return base + '/relay/0?turn=' + action;
    if (plug.kind === 'shelly2') return action === 'toggle' ? base + '/rpc/Switch.Toggle?id=0' : base + '/rpc/Switch.Set?id=0&on=' + (action === 'on');
    return base + '/cm?cmnd=Power%20' + (action === 'toggle' ? 'TOGGLE' : action === 'on' ? 'On' : 'Off');
  }

  function isSetUp(plug) {
    return !!(urlFor(plug, 'on') && urlFor(plug, 'off'));
  }

  const state = new Map();     // plug object -> { on, timer, lastSent }

  function stateOf(plug) {
    if (!state.has(plug)) state.set(plug, { on: false, timer: 0, lastSent: 0 });
    return state.get(plug);
  }

  /** Can this page call that address at all? An https page cannot call plain http. */
  function canReach(url) {
    if (!url) return false;
    return !(root.location && root.location.protocol === 'https:' && /^http:/i.test(url));
  }

  /** Fire the request. Resolves to { ok, url, reason }. Never throws. */
  async function send(plug, action) {
    const st = stateOf(plug);
    // a custom plug has no toggle address, so the lab keeps track of which way it last went
    if (action === 'toggle' && plug.kind === 'custom') action = st.on ? 'off' : 'on';
    const url = urlFor(plug, action);
    if (!url) return { ok: false, url: null, reason: 'Not set up yet' };
    if (!canReach(url)) return { ok: false, url, reason: 'Open the lab from http://localhost to reach a plug' };
    st.on = action === 'toggle' ? !st.on : action === 'on';
    st.lastSent = Date.now();
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const giveUp = ctrl ? setTimeout(() => ctrl.abort(), 3000) : 0;
      await fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined });
      clearTimeout(giveUp);
      return { ok: true, url, reason: 'Sent' };
    } catch (e) {
      return { ok: false, url, reason: 'No answer from the plug' };
    }
  }

  /**
   * An outline was touched. Does what the plug's mode says, at most once every 700 ms so a
   * hand hovering on the edge cannot chatter a relay.
   */
  function trigger(plug, onResult) {
    if (!isSetUp(plug)) return false;
    const st = stateOf(plug), now = Date.now();
    const report = r => { if (onResult) onResult(r); };
    if (plug.mode === 'timed') {
      clearTimeout(st.timer);
      const secs = Math.max(1, Math.min(600, Number(plug.seconds) || 5));
      st.timer = setTimeout(() => send(plug, 'off').then(report), secs * 1000);
      if (st.on && now - st.lastSent < secs * 1000) return true;     // already on: the touch only restarts the clock
      send(plug, 'on').then(report);
      return true;
    }
    if (now - st.lastSent < 700) return false;
    send(plug, 'toggle').then(report);
    return true;
  }

  const api = { KINDS, urlFor, isSetUp, canReach, send, trigger, stateOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.Lab) root.Lab.plugs = api;
})(typeof window !== 'undefined' ? window : globalThis);
