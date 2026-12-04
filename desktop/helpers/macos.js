// Window tracker for macOS. Run with: osascript -l JavaScript macos.js <ownPid>
// Prints one JSON line about 25 times a second:
//   {"aware":true,"down":false,"wins":[[x,y,w,h],...]}
// Units are points (the same as the app's own). "down" is the left mouse button.
// Needs no permissions: window sizes are public, only window titles would need Screen Recording.
ObjC.import("CoreGraphics");
ObjC.import("Foundation");

const KEEP_LAYERS = [0, 3, 8, 20, 24, 25, 101]; // windows, floating panels, Dock, menu bar, pop-up menus

function emit(text) {
  const data = $(text + "\n").dataUsingEncoding($.NSUTF8StringEncoding);
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(data);
}

function snapshot(ownPid) {
  const opts = $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements;
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(opts, $.kCGNullWindowID)));
  const wins = [];
  for (const w of list) {
    if (w.kCGWindowOwnerPID === ownPid) continue;
    if (KEEP_LAYERS.indexOf(w.kCGWindowLayer) < 0) continue;
    if (w.kCGWindowAlpha !== undefined && w.kCGWindowAlpha < 0.05) continue;
    const b = w.kCGWindowBounds;
    if (!b || b.Width < 24 || b.Height < 24) continue;
    wins.push([b.X, b.Y, b.Width, b.Height]);
  }
  const down = $.CGEventSourceButtonState(1, 0); // 1 = HID system state, 0 = left button
  return JSON.stringify({ aware: true, down: !!down, wins: wins });
}

function run(argv) {
  const ownPid = parseInt(argv[0] || "0", 10);
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  for (;;) {
    const pool = $.NSAutoreleasePool.alloc.init;
    emit(snapshot(ownPid));
    pool.drain;
    app.delay(0.04);
  }
}
