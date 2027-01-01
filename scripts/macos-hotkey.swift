// Global shortcuts for Kinetix, from any app. Optional; needs Apple's command line tools.
//
//   npm run hotkey
//   npm run hotkey -- --listen option+space --rewind cmd+shift+r
//
// It registers only these key combinations with macOS, so it needs no Accessibility
// permission and cannot see anything else you type. It talks only to localhost.
import AppKit
import Carbon.HIToolbox

setvbuf(stdout, nil, _IOLBF, 0)

func quit(_ message: String) -> Never {
  FileHandle.standardError.write(Data("\(message)\n".utf8))
  exit(1)
}

let port = ProcessInfo.processInfo.environment["PORT"].map { UInt16($0) ?? 0 } ?? 3305
if port == 0 { quit("PORT is not a number.") }
let home = "http://localhost:\(port)/"

// MARK: Which keys

var shortcuts = ["listen": "cmd+shift+k", "rewind": "cmd+shift+j"]
var arguments = Array(CommandLine.arguments.dropFirst())
while !arguments.isEmpty {
  let name = arguments.removeFirst()
  guard name.hasPrefix("--"), shortcuts[String(name.dropFirst(2))] != nil, !arguments.isEmpty else {
    quit("Usage: npm run hotkey -- [--listen cmd+shift+k] [--rewind cmd+shift+j]. Use \"off\" to leave one out.")
  }
  shortcuts[String(name.dropFirst(2))] = arguments.removeFirst().lowercased()
}

let modifiers: [String: Int] = [
  "cmd": cmdKey, "command": cmdKey, "shift": shiftKey, "option": optionKey, "alt": optionKey, "ctrl": controlKey, "control": controlKey,
]

// The key that types this character on the current keyboard layout.
func keyCode(_ name: String) -> UInt32? {
  if name == "space" { return UInt32(kVK_Space) }
  guard name.count == 1, let source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource()?.takeRetainedValue(),
    let pointer = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
  let data = Unmanaged<CFData>.fromOpaque(pointer).takeUnretainedValue() as Data
  return data.withUnsafeBytes { bytes in
    let layout = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress!
    for code in UInt16(0)..<128 {
      var dead: UInt32 = 0
      var length = 0
      var typed = [UniChar](repeating: 0, count: 4)
      UCKeyTranslate(layout, code, UInt16(kUCKeyActionDown), 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, 4, &length, &typed)
      if length == 1, String(utf16CodeUnits: typed, count: 1) == name { return UInt32(code) }
    }
    return nil
  }
}

// MARK: Reaching Kinetix

// Brings the open tab to the front. macOS asks once whether this may control the browser.
func showTab() {
  let chromes = ["com.google.Chrome", "com.brave.Browser", "com.microsoft.edgemac", "com.vivaldi.Vivaldi"]
  for app in NSWorkspace.shared.runningApplications {
    guard let id = app.bundleIdentifier, chromes.contains(id) || id == "com.apple.Safari" else { continue }
    let select = id == "com.apple.Safari" ? "set current tab of w to tab i of w" : "set active tab index of w to i"
    let script = """
      tell application id "\(id)"
        repeat with w in windows
          repeat with i from 1 to count of tabs of w
            if URL of tab i of w starts with "\(home)" then
              \(select)
              set index of w to 1
              activate
              return true
            end if
          end repeat
        end repeat
      end tell
      return false
      """
    var problem: NSDictionary?
    let found = NSAppleScript(source: script)?.executeAndReturnError(&problem).booleanValue ?? false
    if let problem { print("Could not look for the tab: \(problem[NSAppleScript.errorMessage] ?? "unknown error")") }
    if found { return }
  }
}

// Tells the open tab first, because opening the link would restart it and lose what Rewind
// remembers. Opens the link if there is no tab.
func trigger(_ action: String) {
  var request = URLRequest(url: URL(string: "\(home)api/shortcut")!, timeoutInterval: 3)
  request.httpMethod = "POST"
  request.setValue("application/json", forHTTPHeaderField: "content-type")
  request.httpBody = try? JSONEncoder().encode(["action": action])
  URLSession.shared.dataTask(with: request) { data, response, _ in
    let answer = data.flatMap { try? JSONDecoder().decode([String: Bool].self, from: $0) }
    DispatchQueue.main.async {
      guard (response as? HTTPURLResponse)?.statusCode == 200, let answer else {
        NSSound.beep()
        print("Kinetix is not running at \(home) Start it with: npm start")
        return
      }
      if answer["delivered"] == true { showTab() } else { NSWorkspace.shared.open(URL(string: "\(home)?action=\(action)")!) }
    }
  }.resume()
}

// MARK: Registering

let names = shortcuts.filter { $0.value != "off" }.keys.sorted()
if names.isEmpty { quit("Both shortcuts are off.") }

var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
  var id = EventHotKeyID()
  GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id)
  trigger(names[Int(id.id)])
  return noErr
}, 1, &pressed, nil, nil)

for (index, name) in names.enumerated() {
  let parts = shortcuts[name]!.split(separator: "+").map(String.init)
  let held = parts.dropLast().map { modifiers[$0] }
  // Shift alone would take a capital letter away from every app.
  guard let key = parts.last.flatMap(keyCode), !held.contains(nil), held.contains(where: { $0 != shiftKey }) else {
    quit("\(shortcuts[name]!) is not a shortcut. Use cmd, option, ctrl or shift, and a letter, a digit or space, such as cmd+shift+k.")
  }
  var reference: EventHotKeyRef?
  let status = RegisterEventHotKey(key, UInt32(held.reduce(0) { $0 | $1! }), EventHotKeyID(signature: 0x4B4E_5458, id: UInt32(index)), GetApplicationEventTarget(), 0, &reference)
  if status != noErr { quit("\(shortcuts[name]!) is taken by another app. Choose another one with --\(name).") }
  print("\(shortcuts[name]!): \(name)")
}
print("Working in every app. Press Ctrl+C here to stop.")

NSApplication.shared.setActivationPolicy(.accessory)
NSApplication.shared.run()
