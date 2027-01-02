# Styles

Styles change how parts of the app look, with rules like CSS: space, corners, size, colors, or hiding a part. They are in **Settings > Duskcord > Styles**, and they are part of the app, not a plugin.

## Write a rule

```css
/* Parts of the component Avatar, with square corners */
Avatar {
    border-radius: 4;
}

/* Your own messages on a soft background */
message:self {
    background: theme(BACKGROUND_MOD_SUBTLE);
}
```

1. Open **Settings > Duskcord > Styles**, or type `/styles`.
2. Write rules in the box. They show a moment after you stop typing.
3. A bar at the top says that the styles are not kept. Tap **Undo** to go back, or **Keep**.
4. After **Keep**, check that everything looks right, and tap **Keep** once more within 15 seconds. Otherwise the styles from before come back by themselves.

Styles that are not kept go away when the app starts again. So a rule that hides the whole app can't stay by mistake.

**Use styles** turns them on the same way: they show at once, and stay only once you keep them. Turning them off is kept at once, as it can't hide anything.

**Add an example** adds a few message rules to start from. **Copy** and **Paste** share rules as text. Problems in the rules show below the box, with their line and column, and the rest of the rules still work.

## Pick a part

The names in a rule are the names of the parts that the [element inspector](developer-tools.md#element-inspector) shows.

1. Tap **Pick a part** on the Styles page, or type `/inspect`.
2. Go to the screen with the part, and tap it.
3. In the panel, tap the brush, **Style this part**.

The Styles page opens with an empty rule for that part at the end. For a native part such as `View`, the rule starts with the nearest component above it, such as `MessageContent View`, as `View` alone takes every view of the app. When the part has a `testID`, a `nativeID` or a short `accessibilityLabel`, the rule uses it too.

## Selectors

| Selector | Takes |
| --- | --- |
| `Avatar` | Every part of the component named `Avatar` |
| `View`, `Text`, `Image` | Every native part of that kind. `ScrollView`, `TextInput`, `Switch`, `Modal` and `SafeAreaView` work too, and so does the native name, such as `RCTView` |
| `*` | Every part |
| `Header Text` | A `Text` anywhere inside a `Header` |
| `Header > Text` | A `Text` right inside a `Header` |
| `[accessibilityLabel]` | Parts with that prop |
| `[accessibilityLabel="Search"]` | Parts with that value of the prop. `^=` starts with it, `$=` ends with it, `*=` holds it, and `~=` has it as one of its words |
| `[label="search" i]` | The same, with upper and lower case as one |
| `[user.id=@me]` | A prop inside a prop. `@me` is the ID of the account you are signed in with |
| `:not(Header)` | Parts that the selector inside doesn't take |
| `A, B` | Parts that either selector takes |

A rule for a component changes the native parts at its top: the first native part on each branch below it. Native parts are what Android shows, so only they can change.

`A > B` skips what React puts between them without a name, such as contexts, and wrappers with the same name. A selector can have up to 12 parts, counting those inside `:not()`.

An attribute on the part itself follows its props at once. An attribute on a component, or on a part above, is checked again shortly after the app changes, as the native part doesn't change with such props.

When two rules set the same property, the one with more attributes and pseudo-classes wins, then the one with more names. On a tie, the later rule wins. `!important` after a value wins over all of that.

## Properties

Numbers are pixels, as Android counts them: `8`, `8px` and `8dp` are the same. A property that a part doesn't have does nothing on it, such as `color` on a `View`.

| Kind | Properties |
| --- | --- |
| Size | `width`, `height`, `min-width`, `min-height`, `max-width`, `max-height`, `flex-basis`, `aspect-ratio` (such as `16/9`) |
| Space | `margin`, `padding` (one to four numbers), `margin-top` and the other sides, `margin-horizontal`, `margin-vertical`, the same for `padding`, `gap`, `row-gap`, `column-gap` |
| Place | `position` (`relative`, `absolute`, `static`), `top`, `right`, `bottom`, `left`, `z-index` |
| Corners and borders | `border-radius` (one to four numbers), `border-top-left-radius` and the other corners, `border` (such as `1 solid red`), `border-width`, `border-color`, `border-style`, and each side, such as `border-top-width` |
| Layout | `display` (`flex`, `none`, `contents`), `flex-direction`, `flex-wrap`, `align-items`, `align-self`, `align-content`, `justify-content`, `flex`, `flex-grow`, `flex-shrink`, `overflow` |
| Look | `opacity`, `background-color` or `background`, `tint-color`, `elevation`, `transform`, `object-fit`, `pointer-events` |
| Text | `color`, `font-size`, `line-height`, `letter-spacing`, `font-family`, `font-weight`, `font-style`, `text-align`, `text-transform`, `text-decoration-line`, `text-decoration-color` |

`display: none` hides a part, and the space around it closes. `opacity: 0` hides it and keeps its space. Sizes and places also take a percentage such as `50%`, and `width`, `height`, `margin`, the sides and `flex-basis` take `auto`. A part that the app hides stays hidden, whatever the rules say.

Numbers go up to 1,000,000. `z-index` takes whole numbers from -10,000 to 10,000, and `elevation` takes 0 to 1,000, so Duskcord's bar at the top always stays above the app.

`transform` takes `scale(1.1)`, `scale(1, 2)`, `scaleX()`, `scaleY()`, `rotate(5deg)`, `rotateX()`, `rotateY()`, `rotateZ()`, `skewX()`, `skewY()`, `translate(4, 0)`, `translateX()` and `translateY()`. Angles are in `deg`, `rad`, `turn` or `grad`.

Colors are `#5865f2`, `#5865f280` with alpha, a CSS name such as `red`, `rgb()`, `rgba()`, `hsl()`, `hsla()`, or `theme(TEXT_MUTED)`. A theme color follows the theme that shows, also a [theme of Duskcord](themes.md), and the rules change with it. `theme(TEXT_MUTED, 50%)` takes half of the color's alpha.

## Message rules

Discord draws the chat natively, from rows of data. So messages have their own rules, which change those rows.

```css
message:mentioned {
    border-left-color: #f0b232;
}

message[author="123456789012345678"] {
    name-color: #e91e63;
}
```

| Selector | Takes |
| --- | --- |
| `message` | Every message |
| `:self` | Your own messages |
| `:mentioned` | Messages that mention you |
| `:bot` | Messages of bots |
| `[author="ID"]`, `[channel="ID"]`, `[guild="ID"]` | Messages of a user, in a channel, or in a server. `@me` works here too |
| `:not(...)` | Messages that the parts inside don't take |

| Property | Changes |
| --- | --- |
| `background` or `background-color` | The color behind the message |
| `border-left-color` | The line at the side, as on a mention |
| `color` | The text |
| `link-color` | Links |
| `name-color` | The name of the author. It wins over the color of the role, also a gradient |
| `timestamp-color` | The time |
| `attachment-opacity` | Pictures and files, from 0 to 1 |

The background stays as Discord has it while you edit a message. When message rules change, Duskcord asks the chat to draw its rows again.

Message rules can't hide messages, or change their spacing, corners or size, and such a property shows a problem below the box. The rows have no facts for spacing, corners or size. To hide a message, its row would have to go, but Discord decides before the rows are made which messages show the name of their author. So the next message of the same author could show without its name, right under someone else's message. A jump to a hidden message, such as from a reply, would find no row to go to. To hide someone's messages, block or ignore them in Discord.

## Safety

- Rules are text, not code. They can't run anything, load pictures, or read anything.
- Duskcord's own parts never change: the bar at the top, notices, the element inspector, and the Styles page itself. The parts of React Native around the app don't change either.
- Rules can still hide other screens, such as a window that opens above the Styles page. The bar at the top stays above everything, so **Undo** always works, and so does the countdown.
- If Duskcord can't draw above the app, there is no bar. Then **Keep** and **Undo** are on the Styles page, and a restart takes away styles that are not kept.
- In recovery mode, styles are off, and Duskcord leaves React Native's calls alone. The page still opens, so you can fix the rules. Rules that you keep there stay off until you turn styles on after a normal start, as you couldn't see them.
- The command `/styles` with **Turn styles off** turns them off from the chat, and keeps that. **Use styles** on the page does the same. **Turn styles on** shows them, to keep with the bar.
- If applying the rules fails 50 times, the engine takes the styles off the screen and stops until the app starts again.
- The rules can be up to 100,000 characters. Up to 2,000 rules apply, each selector of a rule counting as one, and your own rules come first in that count.

## Status

The page shows how the engine works on your phone:

| Line | What it means |
| --- | --- |
| Connected to React Native | Rules for parts can work. Below: how many parts React made, and how many of them got styles |
| Waiting for React Native | The app didn't make its first screen yet, or React Native didn't take the calls of Duskcord |
| Only message rules work | This app lacks React Native's new architecture, so rules for parts can't work |
| Last apply | How many parts changed when the rules last changed, and how long it took |
| Connected to the chat | Message rules can work. Below: how many messages got styles |
| Matching stopped early | Rules may have missed these parts, as matching them took too many steps. Selectors with fewer parts, or with `>` between parts, cost less |
| Errors | What failed, with the last error |

## In Discord's Phoenix client

Phoenix draws its screens without React, so a rule can't ask for a component or a prop there. It can ask for the kind of a view, such as `View`, `Text` or `Image`, for the views around it, and for the name that Discord gave the view. Message rules work too:

```css
[accessibilityId="composer.gift"] {
    display: none;
}

message:self {
    background: theme(BACKGROUND_MOD_SUBTLE);
}
```

- **Pick a part** lists the names of the parts on the screens that you opened since Discord started. Open the screen first if a part is missing. A tap on a name adds a rule that colors the part red, so you see where it is. Write your own properties in its place.
- There is no bar at the top. **Undo** and **Keep** are on the page, below the rules. Styles that you don't keep go with the next start.
- A rule for a component or for another prop is left out there. The status on the page counts the rules that show and the ones that are left out, and the parts that have a style now.
- Colors, borders, corners, size, space, the look of text and hiding a view work. What places a view among its neighbors doesn't.
- Of the message rules, `link-color` and `attachment-opacity` have no place in Phoenix. `:mentioned` takes messages that mention you by name or everyone, but not one of your roles.
- The countdown and recovery mode work as above.

[phoenix.md](phoenix.md#styles-on-phoenixs-screens) has every selector and property that works there, and how it works.

## For plugins and themes

Plugins can add rules with `api.styles`, see [plugins.md](plugins.md#styles). A theme can bring rules too, which can also use its settings with `var()` and `@if`, see [themes.md](themes.md#styles). The page lists both under **Styles of the theme and plugins**, with how many rules each has and how many problems.

When rules disagree, your own win over the theme's, and the theme's win over the ones of plugins. Your own rules also come first in the count of 2,000 rules, then the theme's.

## How it works

React Native's renderer takes the functions that make native parts from `nativeFabricUIManager` once, while its module loads. Duskcord swaps that object for a copy with its own functions only while modules of Discord load, until the renderer took them. The native side reads the same object when a screen starts and expects its own there, so the swap never lasts past a module's load.

Then each part that React makes or changes passes through the engine. Where rules match, it adds their props to what React sends. When the rules change, the engine makes new copies of the parts on screen the way React does: changed parts first, then each part above them, up to the root. React goes on with the new copies, as they replace the old ones in its own records.

The new copies wait while React has work that it hasn't put on screen yet, up to a second and a half, as that work goes on from the parts of before. Rules that read props of a component or of a part above are checked again shortly after React puts a change on screen.

Message rules change the rows that `generateMessageRowData` makes for the chat. This was checked in Discord 360.9.
