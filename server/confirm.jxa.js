// JXA-Skript (JavaScript for Automation), wird von confirm.js per
//   osascript -l JavaScript confirm.jxa.js
// aufgerufen. Eingabe ueber stdin: { message, purpose }, Ausgabe: { confirmed, reason }.
// Zeigt den Dialog und verlangt danach Touch ID bzw. das Mac-Passwort. Greift auf kein anderes Programm zu und
// braucht darum keine Berechtigung. Jeder Fehler zaehlt als Ablehnung.

function readStdin() {
  ObjC.import('Foundation');
  var data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  return ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
}

function run() {
  var reason;
  try {
    var request = JSON.parse(readStdin());
    reason = askUser(request.message) || authenticate(request.purpose);
  } catch (e) {
    reason = 'The confirmation failed: ' + String(e && e.message ? e.message : e);
  }
  return JSON.stringify({ confirmed: reason === null, reason: reason });
}

// null, wenn der Nutzer auf "Send" klickt, sonst der Grund
function askUser(message) {
  var answer;
  try {
    // osascript ist ein Hintergrundprogramm: erst nach vorn holen, sonst liegt der Dialog hinter anderen Fenstern
    ObjC.import('AppKit');
    $.NSApplication.sharedApplication.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
    $.NSApp.activateIgnoringOtherApps(true);
    var me = Application.currentApplication();
    me.includeStandardAdditions = true;
    answer = me.displayDialog(message, {
      withTitle: 'Send email?',
      buttons: ['Don’t Send', 'Send'],
      defaultButton: 'Don’t Send',
      cancelButton: 'Don’t Send',
      withIcon: 'caution',
      givingUpAfter: 120
    });
  } catch (e) {
    return 'Declined on the Mac, or the dialog could not be shown.';
  }
  if (!answer || answer.gaveUp || answer.buttonReturned !== 'Send') return 'Not confirmed on the Mac (timed out or declined).';
  return null;
}

// Touch ID bzw. Mac-Passwort: null oder der Grund. Scheitert alles, wird NICHT gesendet (fail closed).
function authenticate(reason) {
  try {
    ObjC.import('LocalAuthentication');
    ObjC.import('Foundation');
    var ctx = $.LAContext.alloc.init;
    var POLICY = 2; // LAPolicyDeviceOwnerAuthentication: Touch ID oder Benutzerpasswort
    if (!ctx.canEvaluatePolicyError(POLICY, null)) {
      return 'Touch ID/password prompt is not available on this Mac.';
    }
    var state = { done: false, ok: false, msg: '' };
    ctx.evaluatePolicyLocalizedReasonReply(POLICY, reason, function (success, err) {
      state.ok = success === true || success === 1 || String(success) === 'true';
      if (!state.ok) {
        try { state.msg = ObjC.unwrap(err.localizedDescription); } catch (e) { state.msg = ''; }
      }
      state.done = true;
    });
    var deadline = Date.now() + 90000;
    while (!state.done && Date.now() < deadline) {
      $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.25));
    }
    if (!state.done) return 'Touch ID/password: timed out. Nothing was sent.';
    return state.ok ? null : 'Touch ID/password declined' + (state.msg ? ': ' + state.msg : '') + '. Nothing was sent.';
  } catch (e) {
    return 'Touch ID/password prompt failed: ' + String(e && e.message ? e.message : e);
  }
}
