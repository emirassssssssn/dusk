package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.phoenix.ui.ButtonStyle
import app.duskcord.xposed.phoenix.ui.Icons
import app.duskcord.xposed.phoenix.ui.Icons.RETRY
import app.duskcord.xposed.phoenix.ui.LayoutColors
import app.duskcord.xposed.phoenix.ui.Node
import app.duskcord.xposed.phoenix.ui.button
import app.duskcord.xposed.phoenix.ui.card
import app.duskcord.xposed.phoenix.ui.column
import app.duskcord.xposed.phoenix.ui.image
import app.duskcord.xposed.phoenix.ui.label
import app.duskcord.xposed.phoenix.ui.pressCard
import app.duskcord.xposed.phoenix.ui.row
import app.duskcord.xposed.phoenix.ui.switch
import app.duskcord.xposed.phoenix.ui.switchRow
import app.duskcord.xposed.phoenix.ui.textBlock
import java.text.Collator
import java.util.Locale

/*
 * The pages of plugins, themes and styles, with the rows of the same pages in the other client. Phoenix runs no
 * plugins, shows no theme and no styles yet, so these pages change what the other client uses, as it allows in
 * recovery mode: plugins turn on and off, a theme of Duskcord can be chosen, and styles can be turned off.
 */

// region Plugins

/** Whether [kind] of the plugins page shows this plugin, as the other client decides it. */
internal fun PluginView.matches(kind: PluginFilterKind): Boolean = when (kind) {
    PluginFilterKind.ENABLED -> enabled
    PluginFilterKind.DISABLED -> !enabled
    PluginFilterKind.HAS_ERRORS -> errors.isNotEmpty()
    PluginFilterKind.PENDING_RELOAD -> pendingReload
    PluginFilterKind.PENDING_UPDATE -> pendingUpdate
    // A plugin's own settings need JavaScript, so here only its switch counts
    PluginFilterKind.CONFIGURABLE -> !essential
    PluginFilterKind.INTERNAL -> internal
}

/** The plugins that [filter] shows, in its order. [nameOf] gives the names as the page shows them. */
internal fun List<PluginView>.shownBy(filter: PluginFilter, collator: Collator, nameOf: (PluginView) -> String) =
    filter { plugin ->
        when {
            filter.kinds.isEmpty() -> true
            filter.matchAll -> filter.kinds.all(plugin::matches)
            else -> filter.kinds.any(plugin::matches)
        }
    }.sortedWith(
        compareBy(collator, nameOf).let { byName ->
            val order = when (filter.sort) {
                PluginSort.NAME -> byName
                PluginSort.ENABLED_FIRST -> compareByDescending(PluginView::enabled).then(byName)
            }
            if (filter.reverse) order.reversed() else order
        },
    )

/** The installed plugins as cards, as the plugins page lists them in the other client. */
internal fun Pages.pluginsSections(): List<Node> {
    val intro = buildList {
        add(note(t.pluginsInPhoenix))
        if (host.recovery) add(recoveryBanner())
    }
    val view = when (val loaded = host.plugins()) {
        Loaded.Loading -> return intro + note(t.loading)
        is Loaded.Failed -> return intro + note(loaded.reason, LayoutColors.DANGER)
        is Loaded.Ready -> loaded.value
    }
    val filter = host.pluginFilter()
    val plugins = view.plugins.shownBy(filter, Collator.getInstance(t.locale)) { t.pluginText(it.name) }
    val filterRow = l.buttonRow(
        "duskcord-plugins-filter", t.filterAndSort, Icons.FILTERS, open(PageId.PluginFilters),
        iconColor = if (filter != PluginFilter()) LayoutColors.BRAND_TEXT else null,
    )
    val other = listOf(
        l.buttonRow(
            "duskcord-plugins-browse", t.browsePlugins, Icons.PLUS, null, enabled = false,
            subtitle = t.onlyInOtherClient,
        ),
        l.buttonRow(
            "duskcord-plugins-advanced", t.advanced, Icons.SETTINGS, null, enabled = false,
            subtitle = t.onlyInOtherClient,
        ),
    )
    return buildList {
        addAll(intro)
        if (view.updates > 0 || view.changes > 0) {
            add(l.card(listOf(iconText(Icons.RETRY, t.pendingChangesInPhoenix(view.updates, view.changes)))))
        }
        add(l.section(null, listOf(filterRow)))
        if (plugins.isEmpty()) add(note(t.noPluginsFound)) else plugins.forEach { add(pluginCard(it)) }
        add(l.section(null, other))
    }
}

/** The banner of recovery mode, with the button that leaves it. */
private fun Pages.recoveryBanner(): Node = l.card(
    listOf(
        iconText(Icons.SHIELD, t.recoveryMode, 16.0, 600),
        l.label(t.recoveryModeDescription),
        l.row(listOf(l.button("duskcord-exit-recovery", t.exitRecoveryMode, act(PageAction.Reload), icon = RETRY))),
    ),
)

/** An icon before a text that takes the rest of the row. */
private fun Pages.iconText(icon: String, text: String, size: Double = 14.0, weight: Int = 500): Node {
    val image = l.image(icon, size + 4.0, LayoutColors.TEXT)
    return l.row(listOf(image, l.column(listOf(l.label(text, size, weight)))), gap = 8.0)
}

/** The small icons of a plugin's state, after its name. */
private fun Pages.statusIcons(plugin: PluginView): List<Node> = buildList {
    if (plugin.pendingReload) add(l.image(Icons.RETRY, 18.0, LayoutColors.TEXT))
    if (plugin.pendingUpdate) add(l.image(Icons.REFRESH, 18.0, LayoutColors.TEXT))
    if (plugin.held) add(l.image(Icons.PAUSE, 18.0, LayoutColors.WARNING))
    if (plugin.errors.isNotEmpty() || plugin.failed) add(l.image(Icons.CIRCLE_ERROR, 18.0, LayoutColors.DANGER))
}

/** The switch of a plugin. Essential plugins have none, and one with an update that waits can't be turned. */
private fun Pages.pluginSwitch(plugin: PluginView, id: String, name: String): Node? {
    if (plugin.essential) return null
    val press = act(PageAction.SetPluginEnabled(plugin.id, !plugin.enabled)).takeIf { !plugin.pendingUpdate }
    return l.switch(id, name, plugin.enabled, press)
}

private fun Pages.pluginCard(plugin: PluginView): Node {
    val name = t.pluginText(plugin.name)
    val head = l.row(
        buildList {
            add(l.image(plugin.icon, 24.0, LayoutColors.TEXT))
            add(l.column(listOf(l.label(name, 16.0, 600))))
            addAll(statusIcons(plugin))
            pluginSwitch(plugin, "duskcord-plugin-switch-${plugin.id}", name)?.let(::add)
        },
        gap = 8.0,
    )
    val description = t.pluginText(plugin.description)
    return l.pressCard(
        "duskcord-plugin-${plugin.id}", name, open(PageId.Plugin(plugin.id)),
        listOfNotNull(head, description.takeIf { it.isNotEmpty() }?.let { l.label(it) }),
    )
}

private fun Pages.plugin(id: String) = (host.plugins() as? Loaded.Ready)?.value?.plugins?.firstOrNull { it.id == id }

internal fun Pages.pluginTitle(id: String): String = plugin(id)?.let { t.pluginText(it.name) } ?: t.plugins

/** The options of one plugin, like the sheet that a press on its card opens in the other client. */
internal fun Pages.pluginSections(id: String): List<Node> {
    val plugin = plugin(id) ?: return listOf(note(t.loading))
    val name = t.pluginText(plugin.name)
    return buildList {
        add(pluginInfo(plugin, name))
        add(pluginActions(plugin))
        if (plugin.errors.isNotEmpty()) {
            val errors = l.buttonRow(
                "duskcord-plugin-errors", t.errors, Icons.CIRCLE_ERROR,
                act(PageAction.Copy(plugin.errors.joinToString("\n\n"))), chevron = false,
                subtitle = t.errorsCount(plugin.errors.size), danger = true,
            )
            add(l.section(null, listOf(errors)))
        }
        add(l.section(t.updates, pluginUpdates(plugin, name)))
        add(l.section(t.advanced, pluginAdvanced(plugin, name)))
    }
}

/** The card at the top, with the icon, the name, the switch, who made it and what it does. */
private fun Pages.pluginInfo(plugin: PluginView, name: String): Node {
    val head = l.row(
        buildList {
            add(l.image(plugin.icon, 24.0, LayoutColors.TEXT))
            add(l.column(listOf(l.label(name, 20.0, 600))))
            addAll(statusIcons(plugin))
            pluginSwitch(plugin, "duskcord-plugin-enabled", name)?.let(::add)
        },
        gap = 8.0,
    )
    val author = plugin.author?.let { authorText(it, plugin.contributors, t::contributors) }
    val byline = if (author != null) "${t.byAuthor(author)} \u2022 ${plugin.version}" else plugin.version
    val states = listOfNotNull(
        t.statusPendingReload.takeIf { plugin.pendingReload },
        t.statusPendingUpdate.takeIf { plugin.pendingUpdate },
        t.statusUpdatesPaused.takeIf { plugin.held },
        t.statusError.takeIf { plugin.errors.isNotEmpty() || plugin.failed },
    )
    return l.card(
        buildList {
            add(head)
            add(l.label(byline, 16.0, 500, LayoutColors.TEXT_MUTED))
            t.pluginText(plugin.description).takeIf { it.isNotEmpty() }?.let { add(l.label(it, 16.0)) }
            states.forEach { add(l.label(it, 14.0, 500, LayoutColors.TEXT_MUTED)) }
            if (plugin.essential) add(l.label(t.tooltipEssential, 14.0, 500, LayoutColors.TEXT_MUTED))
        },
        gap = 6.0,
    )
}

private fun Pages.pluginActions(plugin: PluginView): Node = l.row(
    listOfNotNull(
        l.button(
            "duskcord-plugin-clear-data", t.clearData, act(PageAction.ClearPluginData(plugin.id)),
            ButtonStyle.SECONDARY, Icons.FILE_WARNING,
        ),
        if (plugin.internal) {
            null
        } else {
            l.button(
                "duskcord-plugin-uninstall", if (plugin.hasStub) t.uninstallUpdates else t.uninstall,
                act(PageAction.UninstallPlugin(plugin.id)), ButtonStyle.DESTRUCTIVE, Icons.TRASH,
            )
        },
    ),
    gap = 8.0,
)

private fun Pages.pluginUpdates(plugin: PluginView, name: String): List<Node> {
    val repository = when (plugin.origin) {
        PluginOrigin.BUILT_IN -> t.builtIn
        PluginOrigin.SIDELOADED -> t.sideloaded
        PluginOrigin.REPOSITORY -> plugin.repository ?: t.sideloaded
    }
    val pending = plugin.pendingVersion
    val version = when {
        pending != null && pending != plugin.version -> t.versionAfterReload(plugin.version, pending)
        plugin.pendingUpdate -> t.versionUpdatePending(plugin.version)
        else -> "v${plugin.version}"
    }
    val channel = plugin.channel
    return listOfNotNull(
        if (plugin.internal) {
            null
        } else {
            l.switchRow(
                "duskcord-plugin-allow-updates", t.allowUpdates, !plugin.held,
                act(PageAction.SetUpdatesAllowed(plugin.id, plugin.held)), icon = Icons.REFRESH,
                subtitle = if (plugin.held) t.allowUpdatesWarning(name) else null,
            )
        },
        l.buttonRow(
            "duskcord-plugin-repository", t.repository, Icons.NETWORK, null, chevron = false, subtitle = repository,
        ),
        l.buttonRow(
            "duskcord-plugin-version", if (channel != null) t.channel else t.pluginVersion, Icons.LOCATION, null,
            chevron = false, subtitle = if (channel != null) "$channel \u2022 $version" else version,
        ),
    )
}

private fun Pages.pluginAdvanced(plugin: PluginView, name: String): List<Node> = listOfNotNull(
    l.buttonRow(
        "duskcord-plugin-id", "ID", Icons.ID, act(PageAction.Copy(plugin.id)), chevron = false, subtitle = plugin.id,
    ),
    l.buttonRow("duskcord-plugin-status", t.status, Icons.INFO, null, chevron = false, subtitle = "-"),
    l.buttonRow(
        "duskcord-plugin-flags", t.flags, Icons.FLAG, null, chevron = false,
        subtitle = plugin.flags.joinToString(", ").ifEmpty { "-" },
    ),
    plugin.internalFlags.takeIf { it.isNotEmpty() }?.let { flags ->
        l.buttonRow(
            "duskcord-plugin-internal-flags", t.internalFlags, Icons.FLAG, null, chevron = false,
            subtitle = flags.joinToString(", "),
        )
    },
    plugin.dependencies.takeIf { it.isNotEmpty() }?.let { dependencies ->
        l.buttonRow(
            "duskcord-plugin-dependencies", t.dependencies, Icons.LIST, open(PageId.PluginRelations(plugin.id, false)),
            subtitle = t.dependsOnCount(name, dependencies.size),
        )
    },
    plugin.dependents.takeIf { it.isNotEmpty() }?.let { dependents ->
        l.buttonRow(
            "duskcord-plugin-dependents", t.dependents, Icons.LIST, open(PageId.PluginRelations(plugin.id, true)),
            subtitle = t.dependentsCount(dependents.size, name),
        )
    },
)

internal fun Pages.pluginRelationsTitle(page: PageId.PluginRelations): String =
    if (page.dependents) t.dependents else t.dependencies

/** The dependencies of a plugin, or the plugins that depend on it, like the lists that its options open. */
internal fun Pages.pluginRelationsSections(page: PageId.PluginRelations): List<Node> {
    val plugin = plugin(page.id) ?: return listOf(note(t.loading))
    val name = t.pluginText(plugin.name)
    if (page.dependents) {
        val rows = plugin.dependents.map { relatedRow(it, null, showVersion = true) }
        return listOf(l.section(t.dependentsOf(name), rows))
    }
    val installed = plugin.dependencies.mapNotNull { dependency ->
        dependency.plugin?.let { relatedRow(it, dependency, showVersion = true) }
    }
    val unsatisfied = plugin.unsatisfied.map { dependency ->
        val installedPlugin = dependency.plugin
        if (installedPlugin != null) {
            relatedRow(installedPlugin, dependency, showVersion = false, danger = true)
        } else {
            val requirement = t.dependencyRequirement(dependency.range, dependency.optional)
            l.buttonRow(
                "duskcord-relation-missing-${dependency.id}", dependency.id, Icons.CIRCLE_QUESTION,
                act(PageAction.Copy(dependency.id)), chevron = false,
                subtitle = t.notInstalledRequirement(dependency.id, requirement), danger = true,
            )
        }
    }
    return listOfNotNull(
        l.section(t.dependenciesOf(name), installed),
        unsatisfied.takeIf { it.isNotEmpty() }?.let { l.section(t.unsatisfiedDependenciesOf(name), it) },
    )
}

/** A plugin in a list of relations. A press copies what the row says under its name. */
private fun Pages.relatedRow(
    plugin: RelatedPlugin,
    dependency: DependencyView?,
    showVersion: Boolean,
    danger: Boolean = false,
): Node {
    val version = if (showVersion) "@${plugin.version}" else ""
    val requirement = dependency?.let { " " + t.dependencyRequirement(it.range, it.optional) }.orEmpty()
    val subtitle = "${plugin.id}$version$requirement"
    return l.buttonRow(
        "duskcord-relation-${plugin.id}", t.pluginText(plugin.name), plugin.icon, act(PageAction.Copy(subtitle)),
        chevron = false, subtitle = subtitle, danger = danger,
    )
}

/** How the plugins page filters and sorts its list, like the sheet of the other client. */
internal fun Pages.pluginFiltersSections(): List<Node> {
    val filter = host.pluginFilter()
    val filters = PluginFilterKind.entries.map { kind ->
        val on = kind in filter.kinds
        val kinds = if (on) filter.kinds - kind else filter.kinds + kind
        l.choiceRow(
            "duskcord-plugins-filter-${kind.name.lowercase(Locale.ROOT)}", t.filterLabel(kind), on,
            act(PageAction.SetPluginFilter(filter.copy(kinds = kinds))), subtitle = t.filterDescription(kind),
        )
    }
    val sorts = PluginSort.entries.map { sort ->
        l.choiceRow(
            "duskcord-plugins-sort-${sort.name.lowercase(Locale.ROOT)}", t.sortLabel(sort), filter.sort == sort,
            act(PageAction.SetPluginFilter(filter.copy(sort = sort))),
        )
    }
    return listOf(
        l.section(t.filterBy, filters),
        l.section(
            null,
            listOf(
                l.switchRow(
                    "duskcord-plugins-match-all", t.matchAll, filter.matchAll,
                    act(PageAction.SetPluginFilter(filter.copy(matchAll = !filter.matchAll))),
                    subtitle = t.matchAllDescription,
                ),
            ),
        ),
        l.section(t.sortBy, sorts),
        l.section(
            null,
            listOf(
                l.switchRow(
                    "duskcord-plugins-reverse", t.reverseResults, filter.reverse,
                    act(PageAction.SetPluginFilter(filter.copy(reverse = !filter.reverse))),
                ),
            ),
        ),
    )
}

/**
 * The author of a plugin and its contributors, as the byline of the other client writes them:
 * `Ana, Bo, 2 contributors`. An author that doesn't follow the format of contributors stays as it is, without them.
 */
internal fun authorText(author: String, contributors: List<String>, count: (Int) -> String): String {
    val name = contributorName(author) ?: return author
    return name + contributorsText(contributors.mapNotNull(::contributorName), contributors.size, count)
}

/**
 * What a byline adds after the author: the [names] of contributors that fit, like `, Ana, Bo, 2 contributors`.
 * [total] counts the contributors with the ones whose names couldn't be read.
 */
internal fun contributorsText(names: List<String>, total: Int, count: (Int) -> String): String {
    if (total == 0) return ""
    var shown = ""
    var shownCount = 0
    while (shownCount < names.size) {
        val next = if (shownCount == 0) names[0] else "$shown, ${names[shownCount]}"
        if (next.length <= CONTRIBUTOR_NAMES_BREAK) {
            shown = next
            shownCount++
            continue
        }
        // A last name that is short enough comes along, so that the line doesn't end with the count alone
        if (shownCount == names.size - 1 && next.length <= CONTRIBUTOR_NAMES_MAX) {
            shown = next
            shownCount++
        }
        break
    }
    if (shown.isEmpty()) return ", ${count(total)}"
    val left = names.size - shownCount
    return if (left > 0) ", $shown, ${count(left)}" else ", $shown"
}

/** What the other client's field of the rules shows while it is empty. */
private const val STYLES_PLACEHOLDER = "View { margin: 4 }"

/** The start of an address, which the other client leaves out when it names a repository by its address. */
private val URL_SCHEME = Regex("^https?://")

/** Lengths of the names of contributors that a byline shows, as the other client has them. */
private const val CONTRIBUTOR_NAMES_BREAK = 24
private const val CONTRIBUTOR_NAMES_MAX = 36

// endregion

// region Themes

internal fun Pages.themesSections(): List<Node> {
    val intro = note(t.themesInPhoenix)
    val view = when (val loaded = host.themes()) {
        Loaded.Loading -> return listOf(intro, note(t.loading))
        is Loaded.Failed -> return listOf(intro, note(loaded.reason, LayoutColors.DANGER))
        is Loaded.Ready -> loaded.value
    }
    val styles = (host.styles() as? Loaded.Ready)?.value
    val builtIn = listOf(
        l.choiceRow(
            "duskcord-theme-discord", "Discord", view.active == null, act(PageAction.ChooseTheme(null)),
            subtitle = t.discordColorsDescription,
        ),
    ) + view.builtIn.map { theme ->
        l.choiceRow(
            "duskcord-theme-${theme.id}", theme.name, view.active == theme.id, act(PageAction.ChooseTheme(theme.id)),
            subtitle = theme.description?.let(t::themeDescription),
        )
    }
    val added = if (view.added.isEmpty()) {
        listOf(l.textRow("duskcord-themes-none", t.noAddedThemes))
    } else {
        view.added.map { theme ->
            l.choiceRow(
                "duskcord-theme-${theme.id}", theme.name, view.active == theme.id, null,
                subtitle = lines(describeSource(theme), t.addedThemeInPhoenix), enabled = false,
            )
        }
    }
    return listOf(
        intro,
        activeThemeCard(view.activeTheme, styles?.enabled != false),
        l.section(
            null,
            listOf(
                l.buttonRow(
                    "duskcord-themes-browse", t.browseThemes, Icons.COMPASS, null, enabled = false,
                    subtitle = lines(t.browseThemesDescription, t.onlyInOtherClient),
                ),
            ),
        ),
        l.section(t.builtInThemes, builtIn),
        l.section(t.addedByYou, added),
        l.section(
            t.addTheme,
            listOf(
                l.buttonRow(
                    "duskcord-themes-clipboard", t.addFromClipboard, Icons.CLIPBOARD, null, enabled = false,
                    subtitle = lines(t.addFromClipboardDescription, t.onlyInOtherClient),
                ),
                l.buttonRow(
                    "duskcord-themes-file", t.addFromFile, Icons.FILE, null, enabled = false,
                    subtitle = lines(t.addFromFileDescription, t.onlyInOtherClient),
                ),
            ),
        ),
        l.section(
            t.otherActions,
            listOf(
                l.buttonRow(
                    "duskcord-themes-reload", t.themesReloadApp, Icons.RETRY, act(PageAction.Reload), chevron = false,
                    subtitle = t.themesReloadAppDescription,
                ),
            ),
        ),
    )
}

/** The card of the theme that is on, or of Discord's own colors. */
private fun Pages.activeThemeCard(theme: ThemeView?, stylesOn: Boolean): Node {
    if (theme == null) {
        return l.card(
            listOf(
                l.label(t.discordColors, 20.0, 600),
                l.label(t.discordColorsDescription, 14.0, 500, LayoutColors.TEXT_MUTED),
            ),
            gap = 4.0,
        )
    }
    // The other client doesn't leave out an author that the source names again
    val byline = listOfNotNull(
        theme.author?.let(t::themeBy),
        t.themeVersion(theme.version),
        if (theme.builtIn) null else describeSource(theme),
    ).joinToString(" · ")
    val buttons = buildList {
        // The settings of a theme need the settings page of the other client
        if (theme.hasSettings) add(l.button("duskcord-theme-settings", t.settings, null, small = true))
        add(
            l.button(
                "duskcord-theme-copy", t.copy, act(PageAction.CopyTheme(theme.id)), ButtonStyle.SECONDARY, small = true,
            ),
        )
        if (!theme.builtIn) {
            add(
                l.button(
                    "duskcord-theme-remove", t.remove, act(PageAction.RemoveTheme(theme.id)), ButtonStyle.DESTRUCTIVE,
                    small = true,
                ),
            )
        }
    }
    return l.card(
        buildList {
            add(l.label(theme.name, 20.0, 600))
            add(l.label(byline, 14.0, 500, LayoutColors.TEXT_MUTED))
            theme.description?.let { add(l.label(t.themeDescription(it), 16.0)) }
            if (theme.hasStyles) {
                if (stylesOn) {
                    add(l.label(t.hasStyles, 14.0, 500, LayoutColors.TEXT_MUTED))
                } else {
                    add(l.label(t.stylesOff, 14.0, 500, LayoutColors.WARNING))
                }
            }
            add(l.row(buttons, gap = 8.0, align = "start"))
            if (theme.hasSettings) add(l.label(t.themeSettingsInOtherClient, 12.0, 500, LayoutColors.TEXT_MUTED))
        },
    )
}

/** Where an added theme came from, or who made it. */
private fun Pages.describeSource(theme: ThemeView): String? = when (theme.origin?.kind) {
    "repository" -> theme.origin.repository?.let { url ->
        t.fromRepository(theme.origin.repositoryName ?: url.replace(URL_SCHEME, ""))
    }
    "clipboard" -> t.fromClipboard
    "file" -> t.fromFile
    "chat" -> t.fromChat
    else -> theme.author?.let(t::themeBy)
}

// endregion

// region Styles

internal fun Pages.stylesSections(): List<Node> {
    val intro = buildList {
        add(note(t.stylesIntro))
        if (host.recovery) add(note(t.stylesRecovery, LayoutColors.WARNING))
        add(note(t.stylesInPhoenix))
    }
    val view = when (val loaded = host.styles()) {
        Loaded.Loading -> return intro + note(t.loading)
        is Loaded.Failed -> return intro + note(loaded.reason, LayoutColors.DANGER)
        is Loaded.Ready -> loaded.value
    }
    val switch = l.switchRow(
        "duskcord-styles-enabled", t.useStyles, view.enabled, act(PageAction.TurnOffStyles), enabled = view.enabled,
        subtitle = if (view.enabled) t.useStylesDescription else lines(t.useStylesDescription, t.stylesOnInOtherClient),
    )
    // In the order of the other client's buttons below its rules
    val actions = listOf(
        l.buttonRow(
            "duskcord-styles-pick", t.pickPart, Icons.MAGNIFIER, null, enabled = false, subtitle = t.onlyInOtherClient,
        ),
        l.buttonRow(
            "duskcord-styles-example", t.addExample, Icons.STYLES, null, enabled = false,
            subtitle = t.onlyInOtherClient,
        ),
        l.buttonRow("duskcord-styles-copy", t.copy, Icons.COPY, act(PageAction.CopyStyles), chevron = false),
        l.buttonRow(
            "duskcord-styles-paste", t.paste, Icons.CLIPBOARD, null, enabled = false, subtitle = t.onlyInOtherClient,
        ),
        l.buttonRow(
            "duskcord-styles-clear", t.clear, Icons.TRASH, act(PageAction.ClearStyles), chevron = false,
            danger = true, enabled = view.sheet.isNotEmpty(),
        ),
    )
    // The other client's field of the rules, which shows an example while it is empty
    val rules = if (view.sheet.isEmpty()) {
        l.textBlock(STYLES_PLACEHOLDER, LayoutColors.TEXT_MUTED)
    } else {
        l.textBlock(cutEnd(view.sheet))
    }
    val help = l.card(
        listOf(
            l.label(t.howTo, 16.0, 600),
            l.label(t.howToParts),
            l.label(t.howToProps),
            l.label(t.howToAttributes),
            l.label(t.howToMessages),
            l.label(t.howToColors),
        ),
    )
    return buildList {
        addAll(intro)
        add(l.section(null, listOf(switch)))
        add(l.section(t.yourRules, emptyList()))
        add(rules)
        add(l.section(null, actions))
        add(help)
    }
}

// endregion

/** What the pages of plugins, themes and styles show, to tell when they need drawing again. */
internal fun extensionsShown(host: PageHost, page: PageId): Any = when (page) {
    PageId.Plugins, is PageId.Plugin, is PageId.PluginRelations, PageId.PluginFilters ->
        listOf(host.plugins(), host.recovery, host.pluginFilter())
    PageId.Themes -> listOf(host.themes(), host.styles())
    PageId.Styles -> host.styles()
    else -> Unit
}
