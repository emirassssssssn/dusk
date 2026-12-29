import { Corners, SectionNames } from './language/compile'
import { FunctionNames } from './language/evaluate'
import { Bases } from './language/palette'
import { StyleProps } from './language/style-props'

interface Chapter {
    title: string
    text: string
    code?: string
}

const list = (names: readonly string[]) => names.join(', ')

/** The language of the themes, in the order that people need it. */
export const Guide: readonly Chapter[] = [
    {
        title: 'The basics',
        text: `The Studio writes this code for you, and this is how to write it yourself. A theme is made of blocks. Each block has values, with a : between the name and the value, and a ; at the end. Text behind // is only for you. The blocks are ${list(SectionNames)}.`,
        code: `@theme {
    name: "My theme";
    author: "Me";
    base: dark;
}

// The gray and blurple colors of all of Discord
palette {
    background: #16181d;
    text: #e6e6ea;
    accent: #ff7a59;
}`,
    },
    {
        title: 'The base',
        text: `A theme starts from one of Discord's own: ${list(Object.keys(Bases))}. Without a base, it goes with the one that is chosen in Discord's settings.`,
    },
    {
        title: 'The main colors',
        text: 'palette has up to seven colors, and you can leave out any of them: background, text, accent, link, positive, warning, and danger. Each one moves a whole scale of Discord, so every color that comes from it follows. What is written on such a color stays readable.',
        code: `palette {
    background: #16181d;
    accent: #ff7a59;
    link: #7ad7ff;
    positive: #6ddf9a;
    warning: #ffd166;
    danger: #ff6b6b;
}`,
    },
    {
        title: 'Your own names',
        text: 'A name that starts with $ stands for a value. Change it once, and it changes everywhere.',
        code: `$main: #ff7a59;

palette {
    accent: $main;
}

colors {
    TEXT_LINK: lighten($main, 15%);
    BORDER_SUBTLE: alpha($main, 20%);
}`,
    },
    {
        title: 'Many at once',
        text: 'A * stands for anything. An exact name always wins over a name with a *, wherever it is. Between two that are the same, the last one wins.',
        code: `colors {
    BORDER_*: #ffffff20;
    BORDER_STRONG: #ffffff60;
}`,
    },
    {
        title: 'What is there already',
        text: 'own() is the value without your change. discord(NAME) is a color as Discord has it, and color(NAME) as your theme has it. The word default keeps what Discord has.',
        code: `sizes {
    mobile.NAVBAR_HEIGHT: own() + 8;
}

colors {
    TEXT_*: lighten(own(), 5%);
    TEXT_LINK: default;
}`,
    },
    {
        title: 'Working out values',
        text: `Numbers work with + - * / and brackets. These can be in a value: ${list(FunctionNames)}. The ones for colors take the color first, and then how much, such as 20%. legible(color, behind) moves a color until it can be read on the one behind it. light-dark(a, b) is a if the theme starts from a light base, and b otherwise.`,
        code: `$main: hsl(210, 60%, 50%);

colors {
    CARD_BACKGROUND_DEFAULT: mix($main, #000000, 80%);
    TEXT_STRONG: readable($main);
    TEXT_LINK: legible($main, color(BACKGROUND_BASE_LOWER));
    TEXT_MUTED: light-dark(#555555, #aaaaaa);
}`,
    },
    {
        title: 'Colors',
        text: 'colors has the names that the code of Discord uses for a purpose, such as TEXT_LINK. raw has the scales behind them, such as NEUTRAL_86. A change in raw moves every color that uses it. The page "Colors" lists all of them.',
        code: `raw {
    GREEN_NEW_*: hue(own(), 30);
}`,
    },
    {
        title: 'Text',
        text: 'These are the fonts that your phone has, such as serif, monospace, or casual. scale makes all texts bigger or smaller. line-spacing moves the lines apart, from 80% to 200%. boldness makes all texts thinner or bolder by so many steps, from -2 to 2.',
        code: `text {
    family: serif;
    scale: 105%;
    line-spacing: 110%;
    boldness: 1;
}`,
    },
    {
        title: 'Kinds of text',
        text: 'Single kinds of text go in a block with their name, and a block can have more than one name. They can have size, line-height, letter-spacing, family, weight, italic, and uppercase. A weight is thin, light, normal, medium, semibold, bold, extrabold, heavy, or a number from 100 to 900.',
        code: `text {
    "heading-*" {
        letter-spacing: 0.5;
        weight: extrabold;
        uppercase: true;
    }
    code "mono-*" {
        size: own() * 0.9;
    }
}`,
    },
    {
        title: 'Text in older and newer versions of Discord',
        text: 'Newer versions of Discord have other names for some kinds of text: text-md became body-md, text-xxs became footnote, and code became mono-md/bold. A rule for one of the names also changes the other one, so the same theme works in both. The page "Fonts and texts" lists the kinds that your Discord has.',
    },
    {
        title: 'Icons',
        text: 'An icon gets a color, another icon, or a picture. With a block it can also have scale, rotate, opacity, flip, and hidden. The color none shows a picture with its own colors.',
        code: `icons {
    *: #c8c8d0;
    BellIcon: #ffd166;
    GiftIcon: icon(StarIcon);
    SettingsIcon {
        color: #7ad7ff;
        scale: 110%;
        rotate: 15;
    }
}`,
    },
    {
        title: 'Corners, spaces, and sizes',
        text: `corners has ${list(Object.keys(Corners))}. With *, it changes all apart from circles. spacing can be from 25% to 200%. borders makes the lines around things thinner or thicker, from 0% to 300%. The page "Sizes" lists the names for sizes.`,
        code: `corners {
    *: 4;
    round: 12;
}

layout {
    spacing: 90%;
    borders: 150%;
    shadows: off;
}

sizes {
    button.*: own() * 1.1;
}`,
    },
    {
        title: 'Single parts',
        text: 'style changes one part of Discord. Its name is a file of Discord, with or without its folders. Inside are the styles that it has. The page "Parts" shows both, and can mark a part, so you see what it is.',
        code: `style "modules/chat/native/ChatView.tsx" {
    chat {
        padding: 4;
        background-color: #00000040;
    }
}`,
    },
    {
        title: 'The same styles for many parts',
        text: '@mixin gives styles a name. A part takes them over with use, and can still have its own next to them. This keeps a theme short if many parts look the same.',
        code: `@mixin card {
    border-radius: 16;
    border-width: 1;
    border-color: #ffffff20;
}

style "modules/chat/native/ChatView.tsx" {
    chat {
        use: card;
        padding: 4;
    }
}`,
    },
    {
        title: 'Everything that a style can have',
        text: list(Object.keys(StyleProps)),
    },
    {
        title: 'A picture behind the chat',
        text: 'dim is how much of a color lies over the picture. That color is the one of the chat, or tint if the theme has one. fit can be cover, contain, stretch, center, or repeat. The picture loads after you allowed its site on the page of the theme.',
        code: `chat {
    image: url("https://example.com/picture.jpg");
    dim: 70%;
    tint: #101020;
    blur: 4;
}`,
    },
    {
        title: 'More than one theme',
        text: 'One theme is on at a time. The menu of another theme on the first page can put it on top of the one that is on. What the one on top changes wins, and everything else stays. So a theme that only has fonts or icons goes with every theme of colors. "Day and night" on the first page turns one theme on for the day and another one for the night.',
        code: `@theme {
    name: "Only rounder corners";
}

corners {
    *: own() * 1.5;
}`,
    },
    {
        title: 'Mistakes',
        text: 'A mistake only turns off the value that it is in. The page "Code" says what is wrong and in which line. If Discord doesn\'t start three times in a row with a theme, the theme turns itself off.',
    },
]
