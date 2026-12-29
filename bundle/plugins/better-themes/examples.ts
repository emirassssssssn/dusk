/**
 * Themes to start from.
 *
 * Each one shows another part of what themes can do, and says so in its comments.
 */

const Evergreen = `// Three colors are enough for a whole theme.
// Everything in Discord gets a color that fits to them.
@theme {
    name: "Evergreen";
    author: "Better Themes";
    description: "Deep green, made from a palette";
    base: dark;
}

$leaf: #4fb286;

palette {
    background: #10201b;
    text: #d7e8df;
    accent: $leaf;
}

// Single colors can still be something else.
// own() is the color that the palette made.
colors {
    TEXT_LINK: lighten($leaf, 10%);
    MENTION_FOREGROUND: lighten($leaf, 20%);
    MENTION_BACKGROUND: alpha($leaf, 20%);
    BORDER_SUBTLE: alpha($leaf, 18%);
    ICON_STATUS_*: saturate(own(), 10%);
}
`

const Terminal = `// Shows what fonts, corners, and raw colors can do.
@theme {
    name: "Terminal";
    author: "Better Themes";
    description: "Green letters on black, without round corners";
    base: onyx;
}

$green: #39ff88;

palette {
    background: #030604;
    text: #b9f5cf;
    accent: $green;
}

colors {
    TEXT_STRONG: $green;
    TEXT_LINK: #7dd3fc;
    BORDER_*: alpha($green, 22%);
    BACKGROUND_SURFACE_HIGH: #07100a;
    CARD_BACKGROUND_DEFAULT: #07100a;
}

corners {
    // Every corner, apart from circles
    *: 2;
}

text {
    family: monospace;
    code-family: monospace;
    scale: 94%;
    "heading-*" {
        uppercase: true;
        letter-spacing: 1;
    }
}

icons {
    // Only icons that Discord paints, so pictures stay as they are
    *: $green;
}

layout {
    shadows: off;
}
`

const Paper = `// A light theme with another font.
@theme {
    name: "Paper";
    author: "Better Themes";
    description: "Like a book, with warm paper and ink";
    base: light;
}

$ink: #3b3129;
$paper: #f6efe1;

palette {
    background: $paper;
    text: $ink;
    accent: #a4552f;
}

colors {
    TEXT_LINK: #8a3f1d;
    BORDER_SUBTLE: alpha($ink, 14%);
    BACKGROUND_CODE: darken($paper, 4%);
}

text {
    family: serif;
    scale: 104%;
    "text-*" {
        line-height: own() * 1.06;
    }
}

corners {
    md: 8;
    lg: 10;
    xl: 14;
}

layout {
    shadows: off;
}
`

const Bubblegum = `// Shows how to change icons, one by one or many at once.
@theme {
    name: "Bubblegum";
    author: "Better Themes";
    description: "Pink, round, and with icons in many colors";
    base: dark;
}

$pink: #ff7ac6;
$blue: #7ad7ff;

palette {
    background: #24162b;
    text: #f7e6f5;
    accent: $pink;
}

corners {
    sm: 12;
    md: 18;
    lg: 24;
    xl: 32;
}

icons {
    // The more exact name wins, wherever it is
    *: mix($pink, own(), 45%);
    *Voice*: $blue;
    *Microphone*: $blue;
    BellIcon: #ffd166;
    SettingsIcon: #c3a6ff;
    StarIcon {
        color: #ffd166;
        scale: 110%;
        rotate: 12;
    }
}
`

const Aurora = `// Uses all seven colors of a palette, and works out the rest from them.
@theme {
    name: "Aurora";
    author: "Better Themes";
    description: "A night sky with green and violet light";
    version: "1.0";
    base: onyx;
}

$sky: #0a0f1e;
$light: #7cf5c8;
$violet: #a78bfa;

palette {
    background: $sky;
    accent: $violet;
    link: $light;
    positive: #6ddf9a;
    warning: #ffd166;
    danger: #ff6b8b;
}

colors {
    // legible() moves a color until it can be read on what is behind it
    TEXT_BRAND: legible($violet, $sky);
    MENTION_FOREGROUND: legible($light, $sky, 7);
    MENTION_BACKGROUND: alpha($light, 16%);
    // tint() goes toward white, and shade() toward black
    CARD_BACKGROUND_DEFAULT: tint($sky, 6%);
    BORDER_SUBTLE: alpha(complement($violet), 20%);
}

text {
    "heading-*" {
        weight: extrabold;
        letter-spacing: 0.3;
    }
}

corners {
    // own() is what Discord has, so this makes every corner a bit rounder
    *: own() * 1.25;
}
`

const Compact = `// Has no colors at all, so it goes with any theme of Discord or Duskcord.
@theme {
    name: "Compact";
    author: "Better Themes";
    description: "Smaller text and less space, for more on the screen";
}

text {
    scale: 92%;
}

layout {
    spacing: 80%;
}

corners {
    xl: 16;
    xxl: 20;
}
`

const Airy = `// This theme has no colors, so it fits on top of any other one.
// On the first page, open the menu of a theme, and put it on top of the one that is on.
@theme {
    name: "Airy";
    author: "Better Themes";
    description: "Bolder texts with more room, to lie on top of another theme";
}

text {
    // 100% is what Discord has.
    line-spacing: 112%;
    // One step bolder for every text. From -2 to 2.
    boldness: 1;

    // The newer Discord calls this kind "body-*". The rule reaches both.
    "text-*" {
        letter-spacing: 0.2;
    }
    // One block can have more than one name.
    code "mono-*" {
        size: own() * 0.95;
    }
}

layout {
    // The lines around things. 0% takes them away, and 300% is the most.
    borders: 150%;
}

corners {
    md: 14;
    lg: 20;
}
`

/** In the order that they are shown in. */
export const Examples: readonly {
    name: string
    code: string
    about: string
}[] = [
    {
        name: 'Evergreen',
        about: 'Colors from a palette of three',
        code: Evergreen,
    },
    {
        name: 'Terminal',
        about: 'Another font, sharp corners, and green icons',
        code: Terminal,
    },
    {
        name: 'Paper',
        about: 'A light theme that looks like a book',
        code: Paper,
    },
    {
        name: 'Bubblegum',
        about: 'Round, with icons in many colors',
        code: Bubblegum,
    },
    {
        name: 'Aurora',
        about: 'Seven main colors, and values that are worked out',
        code: Aurora,
    },
    {
        name: 'Compact',
        about: 'Only sizes and spaces, with the colors you have',
        code: Compact,
    },
    {
        name: 'Airy',
        about: 'Only texts and lines, to put on top of another theme',
        code: Airy,
    },
]
