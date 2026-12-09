/* reaction.js — single update scheduler for the ProofMesh browser frontend.
 *
 * Takes over the Host-reaction layer that previously lived inline in
 * dashboard.js as two bare setInterval calls: poll cadence, visibility
 * pause/resume, exponential backoff on failing polls, a single in-flight
 * guard, and an immediate first refresh on start / visibility resume.
 *
 * Render sinks are registered by dashboard.js; this module never renders
 * data itself, so the reaction cadence can be reasoned about and tested
 * independently of the view code.
 */
(function () {
  const TICK_MS = 1000;
  const POLL_BASE_MS = 15000;
  const POLL_MAX_MS = 120000;

  const timers = { tick: null, poll: null };
  let failures = 0;
  let inFlight = false;
  let visible = true;
  let started = false;
  let sinks = { tick: null, poll: null, onError: null, onRecover: null };

  function pollDelay() {
    return Math.min(POLL_MAX_MS, POLL_BASE_MS * Math.pow(2, failures));
  }

  function armPoll() {
    if (timers.poll) clearTimeout(timers.poll);
    timers.poll = null;
    if (!started || !visible) return;
    timers.poll = setTimeout(runPoll, pollDelay());
  }

  async function runPoll() {
    if (timers.poll) { clearTimeout(timers.poll); timers.poll = null; }
    if (!started || !visible) return;
    if (inFlight) { armPoll(); return; }
    inFlight = true;
    try {
      await sinks.poll();
      if (failures) {
        failures = 0;
        if (typeof sinks.onRecover === 'function') sinks.onRecover();
      }
    } catch (err) {
      failures += 1;
      if (typeof sinks.onError === 'function') sinks.onError(err, failures);
    } finally {
      inFlight = false;
      armPoll();
    }
  }

  function onVisibilityChange() {
    visible = !document.hidden;
    if (visible) {
      runPoll();
    } else if (timers.poll) {
      clearTimeout(timers.poll);
      timers.poll = null;
    }
  }

  function start(config) {
    if (started) return;
    sinks = Object.assign({}, sinks, config || {});
    started = true;
    visible = !document.hidden;
    timers.tick = setInterval(function () {
      if (visible && typeof sinks.tick === 'function') sinks.tick();
    }, TICK_MS);
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    armPoll();
    runPoll();
  }

  window.PM_REACTION = {
    start: start,
    refresh: runPoll,
    pollDelay: pollDelay,
    stats: function () {
      return { failures: failures, inFlight: inFlight, visible: visible, started: started };
    },
  };
})();
