# Network engine

The network engine helps Discord connect on networks that block it, without a VPN app. It is part of the Android loader. This document is for people who maintain, build, or test it.

Some networks read the server name at the start of a TLS connection and cut the connection off, or give wrong addresses for Discord. The engine sends that start in a way the filter can't match, and looks up addresses over HTTPS if the network's answers are wrong. If Discord can be reached directly, connections stay as they are.

It does on an unrooted phone what GoodbyeDPI does on Windows, in the way that [ByeDPI](https://github.com/hufrea/byedpi) showed: with a proxy on the device, and with nothing but normal sockets. The proxy runs inside Discord's own process, and only Discord can use it.

## What we know about Discord

- The loader is an Xposed module that runs inside Discord's own process. LSPatch or LSPosed loads it in `Application.attachBaseContext`, before Discord connects to anything.
- Discord 352.6 has three network stacks:

  | Stack | Used by | Sockets |
  | --- | --- | --- |
  | Cronet 143, which is Chromium's | `react-native-nitro-fetch` | Native, from `libcronet`. Also uses QUIC. |
  | OkHttp | React Native's WebSockets and more | `java.net.Socket` |
  | reqwest and rustls, in Rust | `liblibdiscore-rn-jsi-module` | Native |

- Voice and video use UDP from native code (`libdiscord`). The engine does not touch them.

**Duskcord 1.5 and older only hooked `java.net.Socket`.** Cronet and Rust never use it, so most of Discord's connections went out unchanged, and the engine could not work where it was needed. That is why connections go through a proxy since 1.6.

**Duskcord 1.6 was slow, and gave up too easily.** Since 1.7, what worked before is in use from the first moment, and every connection helps itself. See [What made 1.6 slow](#what-made-16-slow).

**Duskcord 1.7 to 1.11 were not steady.** A user in Turkey reported on December 24, 2026 that Discord did not connect at all one morning, and connected very slowly during that day. 1.12 fixes what the code shows as causes, and keeps a log across restarts so that the next report says more. See [What made 1.7 unsteady](#what-made-17-unsteady).

## What we know about the block in Turkey

- The providers' DNS servers answer with the address of a block page (`195.175.254.2`) for Discord. [OONI's measurements](https://explorer.ooni.org/findings/267640924000) show that, and connections that are reset after the first message of the TLS handshake.
- Providers differ. Users of similar tools report that split TLS records are enough at Türk Telekom, and that decoys with a short life (5 or 6 hops) work at Superonline. We have not measured that ourselves.

So both are needed: secure DNS, and a method for the ClientHello.

## Why it works this way

| Option | Result |
| --- | --- |
| **Proxy in the app's process** | Chosen. All three stacks support proxies, so no native code has to be changed. No VPN permission, no root, no extra app. |
| **Hooks on `java.net.Socket`** | Kept, for code that was told not to use a proxy. |
| Local `VpnService` | Rejected. It needs the system's VPN consent and a permanent notification, blocks the user's own VPN, costs battery, and needs a full TCP/IP stack in the app. |
| Hooks in the native libraries | Rejected. They would have to change the memory of three libraries that Discord updates all the time, and a mistake there crashes the app. |
| Raw sockets or a packet filter, like GoodbyeDPI | Not possible. Android only gives them to root. The proxy gets the same effects with socket options. |

A proxy opens a port on the device. It only listens on `127.0.0.1`, and before it serves a connection, it looks for the other end among the process's own sockets (`AndroidSocketTuning.isOwnConnection`). Connections from other apps are closed. At the start, the proxy connects to itself to see whether that works. If it doesn't, it stays off.

Android asks for no permission here, because the engine uses none beyond what Discord already has. The engine still asks the user before it changes anything.

## How it works

```
Application.attachBaseContext
  NetworkSupport tweak: installs the hooks, starts the engine
    Turned on before: starts the proxy, and points the network stacks to it
    Something worked on this network before, or on the last one that needed help:
      in use right away, checked in the background
    Nothing worked anywhere yet: the first connections wait for the first method that gets through
    Not asked yet: check the direct way. If it's blocked, ask the user once (status: Permission Required)
```

**What worked before is in use from the first moment.** On a new network, that is what worked on the last one that needed help. Blocks are often the same everywhere, and a network without a block lets it through as well. The check that follows finds out whether it's needed there.

**A search tries all methods nearly at once.** They start 0.15 seconds apart, or as soon as the one before fails. The direct way gets a head start of 0.5 seconds. Where it's known to be blocked, it comes last instead. The first method that gets a secure connection to Discord is in use from then on, while the rest of the checks still run. Each attempt uses another one of Discord's addresses, so a filter that blocks an address for a while doesn't spoil the others.

**Every connection helps itself.** See [What the proxy does](#what-the-proxy-does). So a method that stops working doesn't have to wait for the next check.

**Failures don't make it forget.** If nothing works for a moment, the last plan stays in use, and the engine tries again after 2 seconds, then 4, and so on, up to every 30 seconds.

**A connection counts more than a check.** While the checks find no way through, each of Discord's connections tries all methods. If one gets an answer, the engine checks again right away, and doesn't wait for the next retry.

Connections only wait if the user turned the engine on and no network needed help before, for 5 seconds at most. They never wait on the main thread, or without the user's consent.

A check passes only if all of this happens, with valid certificates:

1. `GET /api/v10/gateway` answers with 200.
2. The Gateway address from that answer opens a WebSocket and sends its Hello.
3. The CDN answers.

The checks send no account data. The engine handles the app's connections to other servers too. The names in `DiscordEndpoints` are for the checks, for the addresses that it saves, and for one difference: connections to others' servers also try the direct way if the method in use fails, as a few servers don't understand split records.

### How the network stacks find the proxy

`ProxySettings.kt` sets this up. It only affects Discord's own process.

| Stack | How |
| --- | --- |
| OkHttp, `HttpURLConnection` | They read the system properties `https.proxyHost` and `https.proxyPort` for every connection. |
| Cronet, WebView | They read the same properties when they start. Later, they read them again when their receiver for proxy changes is called. Chromium keeps that receiver for apps that want to do this. QUIC is off while a proxy is set. |
| Rust | Reads the variable `HTTPS_PROXY` once. It is only set when Discord starts with the engine turned on, because changing the environment later is not safe. That is why Discord has to restart once after the user turns the engine on. |

If the device or a VPN already has a proxy, the engine leaves it in charge and only uses the hooks.

### What the proxy does

1. It reads the `CONNECT` request, looks up the host, and connects. If there are several addresses, the first one that answers wins. If none does within 1.5 seconds, it also asks secure DNS, and tries those addresses next to the first ones.
2. It reads the app's ClientHello and sends it with the method in use.
3. If the connection fails, or there's no answer in the time that three round trips take plus 0.1 seconds (between 0.3 and 3 seconds), the next attempt starts on a new connection: with the method that did best after the first, then the first one again in case something just got lost, then others. Methods that rely on the system sending a part again get two round trips more. They use the addresses from secure DNS, if those arrive within a second. The earlier attempts go on for up to 6 seconds. The first answer wins, and the rest is closed (`Dialer.kt`).
4. The engine learns from that (`Ranking.kt`). It remembers what worked for a host until the network changes. If the method in use keeps failing where another one works, that one takes its place.
5. Everything after the ClientHello is sent once, and passed on as it is. It is encrypted, and the proxy has no key.

A ClientHello has no effect on the server until the handshake is done, so it can be sent more than once. The app only ever sees one connection.

With a decoy, the proxy also checks that the server answered the real ClientHello. Since TLS 1.3, servers repeat the session ID from it. If the decoy got through to the server, the next attempt starts.

### Methods

`Strategy.kt` lists them. A search starts them in this order, after those that are known to work on this network.

| ID | What it does |
| --- | --- |
| `record` | Splits the first TLS record in the middle of the server name. |
| `split` | Splits the first TCP segment after one byte, and in the middle of the server name. |
| `record-split` | Both, with one more cut. |
| `disorder` | Cuts the first TCP segment in the middle of the server name, and lets the first part expire on the way. The filter sees the second part first. The system sends the first part again. |
| `split-disorder` | `disorder` with one more cut after the first byte. |
| `record-disorder` | `split-disorder` with split records. |
| `fake` | Sends a decoy in place of the ClientHello. It names another server, passes the filter, and expires right before Discord's server. The system then sends the real one, which looks like a repetition to the filter. |
| `record-fake` | `fake` with split records. The decoy expires one hop earlier. |
| `record-urgent` | Split records, with one byte of TCP urgent data in between. |

The server's TLS stack gets the same handshake every time. TLS allows split records (RFC 8446, section 5.1), so encryption and certificates are not affected.

**How the pieces stay apart** (`Desync.send`, `AndroidSocketTuning`). A method with TCP cuts only works if each piece leaves the device as a packet of its own. Linux doesn't promise that. While an earlier packet of the connection still waits in the device's queue, the kernel holds a small write back and puts the next write into the same packet (`tcp_should_autocork` in `net/ipv4/tcp.c`). `TCP_NODELAY` doesn't change that. Up to 1.11, the engine wrote the pieces one right after the other, so cuts after the first one were often gone by the time the filter saw the packet. For `split-disorder` and `record-disorder`, the hop limit was also lifted before the held piece left. Since 1.12:

1. On the engine's own sockets, each piece is sent with `MSG_EOR`. Since Linux 4.7, the kernel adds nothing to such a packet, and current kernels don't hold it back either.
2. After each piece, the engine waits until the kernel has sent everything. Where Android lets an app ask (`SIOCOUTQNSD`), it asks, for 20 ms at most. Elsewhere, it waits 4 ms. ByeDPI waits for the same number.
3. A hop limit is only lifted after that wait.

The first line of each run in the log says which of the two waits the device has ("packet timing"). `record`, `disorder` and `fake` never depended on this.

**How the decoy works without root** (`AndroidSocketTuning.sendDecoy`):

1. The decoy goes into a file in memory. `sendfile` sends it without making a copy, with a limited number of hops (`IP_TTL`).
2. After 50 ms, the engine writes the real ClientHello over the decoy in that file, and lifts the limit.
3. The server never confirms the decoy, so the system sends the same memory again. By now, it has the real ClientHello.

The decoy has to get past the filter, but not to the server. `Distances.kt` finds out how far away the server is. It opens connections with different limits and takes the lowest one that gets through, which takes about as long as three connections. The result counts for all servers in the same network, and nearly all of Discord's are.

Some filters block a server completely for a while after they have seen a name they don't like. After a search without a result, every other retry therefore starts with the last method in the list, and leaves more time between them.

### Secure DNS

The engine compares the network's answer for Discord with what it knows, and with one over DNS-over-HTTPS (RFC 8484) if that's different. It switches lookups over if they share no address, or if an answer is an address that no public server can have. If the network gives no answer at all, that may just be a bad moment, so the next start compares them again. After a switch, all host names that Discord's process looks up go to Cloudflare, Google, or AdGuard (unfiltered). On a new network, this can be the case until the first check is done. The question to the user says so, and the settings have a switch for it. Quad9 is not on the list because it dropped HTTP/1.1.

Networks that block Discord often block the best known addresses of these servers too. So the list has more than one address of each: Cloudflare also answers on `162.159.36.1` and `162.159.46.1`, which are next to Discord's own addresses, and AdGuard on `94.140.14.141`. All of them answered from a computer on December 24, 2026, with a certificate for their address. No new provider was added, as the user agreed to these three.

- **Speed:** The connection to the DNS server stays open for 30 seconds, so most lookups take one round trip. Answers are used again right away, and renewed in the background when they are outdated.
- **After a restart:** The addresses of Discord's own servers are saved, so there's no lookup to wait for. Names of other servers never are.
- **If no DNS server can be reached:** `DiscordEndpoints` has the addresses of Discord's main servers. If they change some day, connections to them fail, and lookups still work.
- **If a host of Discord has no answer:** The Gateway names hosts of its own, which no file has an address for. If secure DNS doesn't answer within 0.7 seconds, or nobody answers at all, the connection goes to the address of another one of Discord's hosts (`DiscordEndpoints.siblingOf`). Discord's names lead to the same network of servers, which picks the service by the name in the request. On December 24, 2026, each address that we tried answered for the other names, with a valid certificate. Voice servers (`discord.media`) have addresses of their own and are left out. The lookup goes on, so the next connection has the real answer.

A wrong address can't do harm, as only the real server has a certificate for the name.

### Lifecycle

- One engine per process, and only in Discord's main process.
- A change of networks switches to the plan for the new one, 0.25 seconds after the last event, and triggers a check. If Android only finds out more about the same network, nothing happens.
- Mobile networks are told apart by their carrier. Their addresses change with every connection, so 1.6 took each for a new network.
- Three failed connections to Discord in a row trigger a new check. So does a direct connection that starts to need help, or an address that turns out to be wrong. That happens at most every 5 seconds, then less and less often.
- A failed result is retried after 2 seconds, then less and less often, up to every 30 seconds, for as long as the app is open. Up to 1.11 that went up to 5 minutes, which is long for someone who looks at an app that doesn't connect. That includes being offline, as Android also says that while it holds the app back to save power. The plan stays the same then.
- After a failed result, a connection to Discord that gets an answer triggers a check at once, at most every 5 seconds, then less often.
- In the background, only the first check after a start runs. A change of networks only switches the plan.
- While active, the engine tries the direct way again once a week, after a normal check. It doesn't if the network's DNS is still wrong, so the filter gets to see nothing. If the direct way passes all checks twice in a row, the engine turns itself off. Once isn't enough on a network that needed help: some filters let a connection through now and then, and all of Discord's connections would start the slow way after that.
- When the user turns the engine off, new connections are direct again. The proxy keeps running for open connections, and for Rust until the next start. It passes them on as they are.
- If the proxy couldn't start, it tries again with the next result. Rust only uses it after the next start of the app.
- Nothing but the end of the engine stops the proxy from accepting connections. With every result, and when the app comes to the front, the engine looks whether it still does, and starts that again if not (`LocalProxy.revive`). Discord keeps connecting to the proxy either way, so without it nothing would connect.
- `NetworkEngine.stop()` cancels all work, ends all threads, and leaves connections alone.

### Status

| Status | Meaning |
| --- | --- |
| Initializing | A check is running. |
| Active | A method is in use and passed the checks. |
| Disabled | Not needed, or turned off by the user. |
| Permission Required | The network blocks Discord, and the user has not answered yet. |
| Connection Failed | No internet, a sign-in page, or a problem on Discord's side. |
| Unsupported Network | The network blocks Discord, and no method works. |

Users find it in **Settings > Duskcord > Network**. Without a login, hold two fingers on the screen for 3 seconds right after Discord starts, then choose **Network Diagnostics**.

### Diagnostics

**Copy diagnostics** gives a text with the status, the checks, and:

- **Methods:** every method that the device supports, whether it works on this network, and how many of Discord's connections it got an answer for. A method counts as failed for a connection only if another one got an answer in the same time.
- **Log:** the last 400 entries, also from before Discord was last started, with the day they are from. Each run starts with the versions of Duskcord, Android and the kernel. The screen shows the last 60.
- **Connections:** how many the proxy turned away because they didn't seem to come from Discord. If that number isn't 0 and Discord doesn't connect, the proxy fails to recognize the app.

The log is written to the app's cache a second after something happened. It never leaves the device by itself.

### Files

| Path | Content |
| --- | --- |
| `android/src/main/kotlin/app/duskcord/xposed/network/engine/` | The engine. Plain Kotlin without Android or Xposed, so unit tests can run it. |
| `.../engine/LocalProxy.kt`, `Dialer.kt` | The proxy, and how it gets each connection through. |
| `.../engine/Ranking.kt` | What works on the current network. |
| `.../engine/Strategy.kt`, `SocketStreams.kt`, `Decoy.kt`, `Distances.kt` | The methods, and how they are sent. |
| `android/src/main/kotlin/app/duskcord/xposed/network/` | Proxy settings, hooks, system calls, dialogs, the device's network, the app's lifecycle. |
| `android/src/main/kotlin/app/duskcord/xposed/tweaks/NetworkSupport.kt` | Entry point and bridge methods (`duskcord.network.*`). |
| `bundle/src/plugins/start/settings/` | Settings screen (`DuskcordNetworkSettingScreen.tsx`, `network.ts`). |
| `files/duskcord/network.json` (device) | The user's choices. |
| `cache/duskcord/network-profiles.json` (device) | What worked on the last 16 networks, by a hash of the network's traits. |
| `cache/duskcord/network-addresses.json` (device) | Addresses of Discord's servers. |
| `cache/duskcord/network-journal.json` (device) | The engine's log, so that it lasts across restarts. |

## Security

- Certificate and host name validation stay on, for the app and for the engine's own connections. They use the platform's TLS stack and Discord's network security configuration.
- TLS runs between Discord's network stacks and the server. The proxy passes it on and can't decrypt it. The engine only reads the ClientHello, which is not encrypted, to find the server name.
- The proxy only serves Discord's own process, and only `CONNECT` requests.
- The log covers the engine's own work. It has no hosts, addresses, or account data. `EngineLog.redact` removes them from error texts as a second line of defense. That also holds for the copy in the app's cache.
- The engine reports nothing to anyone.

## Compatibility

| Android | Support |
| --- | --- |
| 10 and above | Everything. |
| 8 and 9 | No `disorder` and no `fake` methods, because `ParcelFileDescriptor.fromSocket` would close the socket there. |
| 7 | Only secure DNS. The checks use the system's TLS stack, which writes to the file descriptor there, where the engine can't reach it. |

This table comes from reading the Android sources, not from tests on devices.

The `fake` methods need a network driver that can send memory without copying it, which nearly all can. If one can't, the server gets the decoy, the check fails, and the engine uses another method.

The engine can't help when:

- the network blocks Discord's IP addresses,
- the filter puts everything back together and also looks at repeated segments,
- the network blocks UDP, which stops voice and video.

The engine does not exist on iOS.

Local law and a network's rules may forbid getting around a block. The question to the user says to only use it where that is allowed.

## Build and test

The engine is part of the normal build. It needs no NDK and no new dependency.

```sh
./gradlew :android:assembleRelease          # the loader, engine included
./gradlew :android:testDebugUnitTest        # engine tests, among others
./gradlew :bundle:testBundle                # bundle tests
```

`NetworkEngineTest` runs the whole engine against `FakeNetwork`. That is a local server with real TLS, behind a filter that reads server names like real equipment does.

### Results so far

Tested on December 17, 2026, on a Windows computer with a direct connection to Discord:

| Test | Result |
| --- | --- |
| Unit tests of the engine and the proxy | Passed, 100 of them. The whole module has 149 |
| Chrome through the proxy, to the real Discord: API, CDN, Gateway WebSocket. Chrome has the same network stack as Cronet | Passed with `record`, `split`, `record-split`, and with secure DNS while the system's lookups lead nowhere |
| curl through the proxy, to the real Discord | Passed, also with `record-urgent` |
| Filter that resets or drops connections by server name (simulated) | The engine got through. The proxy also did when the filter appeared later |
| Filter that also blocks an address for good after it has seen a name (simulated) | The engine got through by another address |
| Filter that puts everything back together (simulated) | The engine reported Unsupported Network, and recovered once the filter was gone |
| Wrong DNS answers, also without any DNS server to ask (simulated) | The engine used secure DNS, or the addresses that it knows |
| 200 connections, where about 30% of the attempts get lost (simulated) | All got an answer, half of them within 0.7 seconds, and the slowest after 1.7 |
| Servers with a wrong, expired, or self-signed certificate | Refused |

### What made 1.6 slow

On networks like those in Turkey, 1.6 took very long to connect, or never did. `ReliabilityTest` runs the engine on a simulated network of that kind, with a round trip of 60 ms. Time until Discord's first connection got an answer:

| Situation | 1.6 | 1.7 |
| --- | --- | --- |
| Very first start | 36.4 s | 0.9 s |
| Next start on the same network | 0.7 s | 0.35 s |
| Mobile data, with new addresses | 36.4 s | 0.35 s |
| The first connections of a start get lost | 282 s | 1.4 s |
| The method in use gets no answers anymore | 3.7 s | 0.9 s |

The causes were: the first connections were let go after 5 seconds without help, and hung at the block page. Each mobile connection looked like a new network. A single failed check threw away what worked. Each connection tried its methods one after another, 3 seconds each. Each lookup made a new connection to the DNS server. These are measurements on a computer. Nobody has measured 1.7 on a phone yet.

### What made 1.7 unsteady

The report of December 24, 2026 came without diagnostics, so the causes below are what the code and the simulation show, not what happened on that phone.

| Cause | Since 1.12 |
| --- | --- |
| Pieces of a ClientHello left the device as one packet now and then, so a method worked for one connection and not for the next | Each piece is sent apart. See [Methods](#methods) |
| A connection whose first attempt got no answer waited 0.5 seconds or more for the next one | 0.3 seconds on a fast network. Measured on the simulated network with a round trip of 60 ms: a connection takes 0.35 seconds, and 0.65 if its first attempt gets lost |
| One direct check that passed turned the engine off for a network, and connections started the direct way from then on | The direct way has to pass twice |
| With no way found, the engine tried again less and less often, up to every 5 minutes. Connections that got through in the meantime changed nothing | Every 30 seconds at most. A connection that gets through triggers a check, and connections try all methods meanwhile |
| A host of Discord without an address couldn't be reached while DNS servers didn't answer | It uses the address of another host of Discord |
| The proxy's thread for new connections could end on an error that nobody expected, and Discord would have kept waiting for it | It can't end, and the engine looks after it |
| The log was gone after a restart, and didn't say which methods work | It lasts, and has a table of methods |
| `duskcord.fs.write` wrote over the file in place. A process that ends in the middle leaves an empty file | It writes another file and renames it. That is for plugins' data, not for the engine |

Tested on December 24, 2026, on a Windows computer:

| Test | Result |
| --- | --- |
| Unit tests of the engine and the proxy | Passed, 122 of them. The whole module has 192 |
| Filter that lets three connections through, at the weekly check and at a check that the user asks for (simulated) | The engine stayed on |
| No way found, then the filter gets weaker without a change of networks (simulated) | Discord's next connection got through, and the engine was Active in under 2 seconds |
| A host of Discord that no DNS server knows, with secure DNS that never answers (simulated) | Connected in under 3 seconds over the address of another host |
| The same without the user's consent | Nothing changed |
| Order of writes, waits and hop limits for each method | As described above. The test replaces the system calls |
| The DNS servers' other addresses, and Discord's names over the addresses of other names, with curl | All answered with a valid certificate |

**Not tested yet:**

- 1.12 on an Android device. 1.7 to 1.11 run on a user's phone in Turkey, and the report above is all we have from there.
- Whether the pieces really leave as packets of their own now. That needs a Linux kernel and a packet capture, and this computer has neither. The claim rests on the kernel's source and on what ByeDPI does. `MSG_EOR`, the wait and `SIOCOUTQNSD` never ran on a device.
- `disorder` and `fake` methods. They need a Linux kernel and real hops, so they only run on a device. The engine uses a method only after it passed the checks on that network.
- A network that really blocks Discord, battery use, and IPv6.

### Test on a device before a release

1. Install on an open network. The status has to be Disabled, and Discord has to start as fast as before.
2. On a network that blocks Discord, start the app. The question has to come once. After **Turn on**, Discord has to ask for a restart, and load after it.
3. Open **Settings > Duskcord > Network**. "App proxy" has to be On, and nearly all connections have to come through the proxy. If not, one of Discord's network stacks doesn't use it.
4. Send a message, upload an image, play a video, and join a voice channel.
5. Switch from Wi-Fi to mobile data and back.
6. Leave the app for 10 minutes and come back. Then force stop it and start it again.
7. Turn the engine off and on again in the settings.
8. Repeat on Android 8 or 9, on 10, and on the newest version.
9. Press **Copy diagnostics** and read the text. The first line of the run has to name the versions. On a blocked network, the method in use has to say "works" with a count that grows, and "turned away by the proxy" has to stay 0.
10. Force stop Discord, start it, and copy the diagnostics again. The log has to have the lines from before the stop.
