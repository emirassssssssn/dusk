package app.duskcord.xposed.link

import java.net.Socket

/**
 * The socket of the computer link. The network engine leaves it alone, as it only carries the link's own frames to
 * the phone's local network, which never needs a way around blocking.
 */
internal class LinkSocket : Socket()
