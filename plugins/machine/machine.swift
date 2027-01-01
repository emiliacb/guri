// Opens the Linux machine of the agents, and gives each connection to a file of this computer to its service. The machine has no network, and no way to begin one with
// this computer but asking for one with the internet, and what it cannot reach is decided here, so not even its root can. Nobody has to close it: it stops some time after the last connection ends, also if who opened it is gone, once Linux says that nothing runs for an agent.
import Foundation
import Virtualization

struct Settings: Decodable {
  let socket: String, disks: [String], seed: String?, saved: String
  let processors: Int, memory: UInt64, idle: Double
}

let port: UInt32 = 1024
let outside: UInt32 = 1025 // where it asks for the internet
let most = 4_096 // connections at once
let ending = 15.0 // for Linux to stop by itself
func leave(_ text: String) -> Never {
  FileHandle.standardError.write(Data((text + "\n").utf8))
  exit(1)
}

func configure(_ settings: Settings) throws -> VZVirtualMachineConfiguration {
  let made = VZVirtualMachineConfiguration()
  made.cpuCount = max(VZVirtualMachineConfiguration.minimumAllowedCPUCount, min(settings.processors, VZVirtualMachineConfiguration.maximumAllowedCPUCount))
  made.memorySize = max(VZVirtualMachineConfiguration.minimumAllowedMemorySize, min(settings.memory, VZVirtualMachineConfiguration.maximumAllowedMemorySize))
  made.platform = VZGenericPlatformConfiguration()
  let loader = VZEFIBootLoader()
  let saved = URL(fileURLWithPath: settings.saved)
  loader.variableStore = FileManager.default.fileExists(atPath: settings.saved) ? VZEFIVariableStore(url: saved) : try VZEFIVariableStore(creatingVariableStoreAt: saved)
  made.bootLoader = loader
  func disk(_ path: String, _ readOnly: Bool) throws -> VZStorageDeviceConfiguration {
    // With the other ways to keep it in memory, Linux gets wrong bytes when this computer has little of it.
    let one = VZVirtioBlockDeviceConfiguration(attachment: try VZDiskImageStorageDeviceAttachment(url: URL(fileURLWithPath: path), readOnly: readOnly, cachingMode: .cached, synchronizationMode: .fsync))
    one.blockDeviceIdentifier = String(URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent.prefix(20)) // with more it does not open
    return one
  }
  made.storageDevices = try settings.disks.map { try disk($0, false) } + (settings.seed.map { [try disk($0, true)] } ?? [])
  made.socketDevices = [VZVirtioSocketDeviceConfiguration()]
  made.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
  try made.validate()
  return made
}

/// Passes what comes from one side to the other until it ends.
func pass(_ from: Int32, _ to: Int32) {
  var bytes = [UInt8](repeating: 0, count: 65_536)
  while true {
    let size = read(from, &bytes, bytes.count)
    if size < 0 && errno == EINTR { continue }
    if size <= 0 { break }
    var sent = 0
    while sent < size {
      let count = bytes.withUnsafeBytes { write(to, $0.baseAddress! + sent, size - sent) }
      if count < 0 && errno == EINTR { continue }
      if count <= 0 { shutdown(from, SHUT_RD); return }
      sent += count
    }
  }
  shutdown(to, SHUT_WR)
}

/// The networks that are not the internet, and the ones where this computer is, with its own addresses.
func isPublic(_ address: in_addr) -> Bool {
  let ip = UInt32(bigEndian: address.s_addr)
  let closed: [(UInt32, UInt32)] = [(0, 8), (0x0A00_0000, 8), (0x6440_0000, 10), (0x7F00_0000, 8), (0xA9FE_0000, 16), (0xAC10_0000, 12), (0xC000_0000, 24), (0xC0A8_0000, 16), (0xC612_0000, 15), (0xE000_0000, 3), (0xA83F_8110, 32)] // the last one is the computer that has this one, in Azure
  if closed.contains(where: { ip >> (32 - $0.1) == $0.0 >> (32 - $0.1) }) { return false }
  var first: UnsafeMutablePointer<ifaddrs>?
  guard getifaddrs(&first) == 0 else { return false }
  defer { freeifaddrs(first) }
  for one in sequence(first: first, next: { $0?.pointee.ifa_next }) {
    guard let one, let own = one.pointee.ifa_addr, own.pointee.sa_family == UInt8(AF_INET), let mask = one.pointee.ifa_netmask else { continue }
    let read = { (from: UnsafeMutablePointer<sockaddr>) in from.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) } }
    let net = read(mask)
    if ip == read(own) || (net != 0 && ip & net == read(own) & net) { return false }
  }
  return true
}

/// The public addresses of a name.
func find(_ name: String) -> [String] {
  var hints = addrinfo(), found: UnsafeMutablePointer<addrinfo>?
  hints.ai_family = AF_INET
  hints.ai_socktype = SOCK_STREAM
  guard getaddrinfo(name, nil, &hints, &found) == 0 else { return [] }
  defer { freeaddrinfo(found) }
  return sequence(first: found, next: { $0?.pointee.ai_next }).compactMap { one in
    guard let address = one?.pointee.ai_addr else { return nil }
    let ip = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr }
    guard isPublic(ip) else { return nil }
    var from = ip, text = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN)) // inet_ntoa has one text for all the threads
    return inet_ntop(AF_INET, &from, &text, socklen_t(text.count)).map { String(cString: $0) }
  }
}

func reach(_ host: String, _ port: UInt16) -> Int32? {
  var address = sockaddr_in()
  address.sin_family = sa_family_t(AF_INET)
  address.sin_port = port.bigEndian
  guard inet_pton(AF_INET, host, &address.sin_addr) == 1, isPublic(address.sin_addr) else { return nil }
  let made = socket(AF_INET, SOCK_STREAM, 0)
  let joined = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(made, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
  if joined == 0 { return made }
  close(made)
  return nil
}

/// What the machine asks for, in its first line: `tcp <address> <port>`, answered with `ok` before what goes through, or `name <name>`, with its addresses.
func answer(_ from: Int32) {
  var line = [UInt8](), byte: UInt8 = 0
  while line.count < 300, read(from, &byte, 1) == 1, byte != 10 { line.append(byte) }
  let words = String(decoding: line, as: UTF8.self).split(separator: " ").map(String.init)
  let say = { (text: String) in _ = Array((text + "\n").utf8).withUnsafeBytes { write(from, $0.baseAddress!, $0.count) } }
  if words.count == 2, words[0] == "name" { return say(find(words[1]).joined(separator: " ")) }
  guard words.count == 3, words[0] == "tcp", let port = UInt16(words[2]), let to = reach(words[1], port) else { return say("no") }
  say("ok")
  let back = DispatchGroup()
  back.enter()
  Thread.detachNewThread { pass(to, from); back.leave() }
  pass(from, to)
  back.wait()
  close(to)
}

final class Machine: NSObject, VZVirtualMachineDelegate, VZVirtioSocketListenerDelegate {
  let settings: Settings, machine: VZVirtualMachine, listener: Int32
  let asked = VZVirtioSocketListener()
  var open = 0, reaching = 0, used = Date(), isEnding = false, asking = 0
  var source: DispatchSourceRead?

  init(_ settings: Settings, _ listener: Int32) throws {
    self.settings = settings
    self.listener = listener
    machine = VZVirtualMachine(configuration: try configure(settings))
    super.init()
    machine.delegate = self
    asked.delegate = self
    (machine.socketDevices.first as? VZVirtioSocketDevice)?.setSocketListener(asked, forPort: outside)
  }

  func listener(_ listener: VZVirtioSocketListener, shouldAcceptNewConnection connection: VZVirtioSocketConnection, from device: VZVirtioSocketDevice) -> Bool {
    if reaching >= most { return false }
    reaching += 1
    Thread.detachNewThread {
      answer(connection.fileDescriptor)
      DispatchQueue.main.async {
        connection.close()
        self.reaching -= 1
      }
    }
    return true
  }

  func start() {
    machine.start { result in
      if case .failure(let error) = result { unlink(self.settings.socket); leave("the machine did not start: \(error.localizedDescription)") }
      print("started")
      let source = DispatchSource.makeReadSource(fileDescriptor: self.listener, queue: .main)
      source.setEventHandler { self.take() }
      source.resume()
      self.source = source
      Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
        if self.open == 0 && Date().timeIntervalSince(self.used) >= self.settings.idle { self.rest() }
      }
    }
  }

  func take() {
    let client = accept(listener, nil, nil)
    guard client >= 0, let device = machine.socketDevices.first as? VZVirtioSocketDevice else { return }
    used = Date()
    device.connect(toPort: port) { result in
      guard case .success(let connection) = result else { close(client); return } // Linux is still starting, and who asks tries again
      self.open += 1
      let both = DispatchGroup()
      for (from, to) in [(client, connection.fileDescriptor), (connection.fileDescriptor, client)] {
        both.enter()
        Thread.detachNewThread { pass(from, to); both.leave() }
      }
      both.notify(queue: .main) {
        close(client)
        connection.close()
        self.open -= 1
        self.used = Date()
      }
    }
  }

  /// Turns off if Linux says that nothing is left: a turn goes on without the gateway that began it. One that does not answer is turned off too.
  func rest() {
    used = Date()
    asking += 1
    let mine = asking
    guard let device = machine.socketDevices.first as? VZVirtioSocketDevice else { return stop() }
    device.connect(toPort: port) { result in
      guard case .success(let connection) = result else { return self.stop() }
      DispatchQueue.main.asyncAfter(deadline: .now() + ending) { if self.asking == mine { self.stop() } }
      Thread.detachNewThread {
        let line = Array("{\"what\":\"off\"}\n".utf8)
        _ = line.withUnsafeBytes { write(connection.fileDescriptor, $0.baseAddress!, $0.count) }
        var byte: UInt8 = 0
        let isBusy = read(connection.fileDescriptor, &byte, 1) == 1 // it only answers to say so
        DispatchQueue.main.async {
          connection.close()
          self.asking += 1
          if !isBusy { self.stop() }
        }
      }
    }
  }

  func stop() {
    if isEnding { return }
    isEnding = true
    source?.cancel()
    unlink(settings.socket) // who comes now opens another one, which waits for the lock of this
    try? machine.requestStop()
    DispatchQueue.main.asyncAfter(deadline: .now() + ending) { self.machine.stop { _ in exit(0) } }
  }

  func guestDidStop(_ virtualMachine: VZVirtualMachine) { unlink(settings.socket); exit(0) }
  func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) { unlink(settings.socket); leave("the machine stopped: \(error.localizedDescription)") }
}

/// A file where only this person can connect.
func listen(_ path: String) -> Int32 {
  var address = sockaddr_un()
  address.sun_family = sa_family_t(AF_UNIX)
  let bytes = Array(path.utf8) + [0]
  guard bytes.count <= MemoryLayout.size(ofValue: address.sun_path) else { leave("the path of the socket is too long") }
  withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
  let made = socket(AF_UNIX, SOCK_STREAM, 0)
  unlink(path)
  umask(0o177)
  let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(made, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
  guard made >= 0, bound == 0, Darwin.listen(made, 128) == 0 else { leave("the socket could not be opened: \(String(cString: strerror(errno)))") }
  return made
}

signal(SIGPIPE, SIG_IGN)
setvbuf(stdout, nil, _IOLBF, 0)
guard CommandLine.arguments.count == 2, let settings = try? JSONDecoder().decode(Settings.self, from: Data(CommandLine.arguments[1].utf8)) else { leave("it needs its settings") }
// Two that write in the same disks would break them. The one that waits here opens when the other one ended.
let lock = open(settings.saved + ".lock", O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
guard lock >= 0, flock(lock, LOCK_EX) == 0 else { leave("the lock could not be taken") }
do {
  let machine = try Machine(settings, listen(settings.socket))
  signal(SIGTERM, SIG_IGN)
  let told = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
  told.setEventHandler { machine.stop() }
  told.resume()
  machine.start()
  withExtendedLifetime((machine, told)) { RunLoop.main.run() }
} catch { leave("the machine cannot be opened: \(error.localizedDescription)") }
