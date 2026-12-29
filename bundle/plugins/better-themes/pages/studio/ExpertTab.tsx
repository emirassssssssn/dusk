import { Design } from '@duskcord/discord/design'
import { getBlockNames, getValues, getVariables } from '../../language/edit'
import ChatPage from '../ChatPage'
import CodePage from '../CodePage'
import ColorsPage from '../ColorsPage'
import GuidePage from '../GuidePage'
import IconsPage from '../IconsPage'
import { getIconsOf } from '../icon-edits'
import PartsPage from '../PartsPage'
import { Row } from '../rows'
import SizesPage, { ShapePage } from '../SizesPage'
import TextPage from '../TextPage'
import { Hint } from '../ui'
import VariablesPage from '../VariablesPage'
import type { TabProps } from '../StudioPage'

const count = (number: number) => (number ? `${number} changed` : undefined)

/** Every single thing that a theme can change, and its code. */
export default function ExpertTab({ editor, id, nav }: TabProps) {
    const { code, theme } = editor
    const mistakes = theme.problems.filter(({ isWarning }) => !isWarning).length

    const countValues = (section: string) =>
        Object.keys(getValues(code, [[section]])).length
    const parts = getBlockNames(code, []).filter(
        ([section]) => section === 'style',
    ).length
    const variables = Object.keys(getVariables(code)).length

    return (
        <>
            <Hint>
                Everything that the other tabs do ends up as code. Here is all
                of it, down to each style of each part of Discord.
            </Hint>
            <Design.TableRowGroup hasIcons title="Code">
                <Row
                    about={
                        mistakes
                            ? `${mistakes === 1 ? '1 mistake' : `${mistakes} mistakes`} to look at`
                            : 'Write the theme yourself'
                    }
                    icon="TextIcon"
                    label="Code"
                    onPress={() =>
                        nav.open(nav => <CodePage id={id} nav={nav} />)
                    }
                />
                <Row
                    about="Values with a name, to use in many places"
                    icon="TagIcon"
                    label="Variables"
                    onPress={() =>
                        nav.open(nav => <VariablesPage id={id} nav={nav} />)
                    }
                    trailing={variables ? `${variables}` : undefined}
                />
                <Row
                    about="Everything that the code can do"
                    icon="CircleQuestionIcon"
                    label="How theme code works"
                    onPress={() => nav.open(nav => <GuidePage nav={nav} />)}
                />
            </Design.TableRowGroup>

            <Design.TableRowGroup hasIcons title="Everything">
                <Row
                    about="Each color by what it is for"
                    icon="PaintPaletteIcon"
                    label="Colors"
                    onPress={() =>
                        nav.open(nav => (
                            <ColorsPage id={id} nav={nav} section="colors" />
                        ))
                    }
                    trailing={count(countValues('colors'))}
                />
                <Row
                    about="The scales that all colors come from"
                    icon="EyeDropperIcon"
                    label="Raw colors"
                    onPress={() =>
                        nav.open(nav => (
                            <ColorsPage id={id} nav={nav} section="raw" />
                        ))
                    }
                    trailing={count(countValues('raw'))}
                />
                <Row
                    about="All at once, or each kind of text"
                    icon="LettersIcon"
                    label="Fonts and texts"
                    onPress={() =>
                        nav.open(nav => <TextPage id={id} nav={nav} />)
                    }
                    trailing={count(
                        countValues('text') +
                            getBlockNames(code, [['text']]).length,
                    )}
                />
                <Row
                    about="Colors and pictures of all icons"
                    icon="StarIcon"
                    label="Icons"
                    onPress={() =>
                        nav.open(nav => <IconsPage id={id} nav={nav} />)
                    }
                    trailing={count(getIconsOf(code).size)}
                />
                <Row
                    about="Round or sharp, wide or narrow, shadows"
                    icon="GridSquareIcon"
                    label="Corners and spaces"
                    onPress={() =>
                        nav.open(nav => <ShapePage id={id} nav={nav} />)
                    }
                    trailing={count(
                        countValues('corners') + countValues('layout'),
                    )}
                />
                <Row
                    about="Heights, widths, and gaps with a name"
                    icon="ArrowLargeUpIcon"
                    label="Sizes"
                    onPress={() =>
                        nav.open(nav => <SizesPage id={id} nav={nav} />)
                    }
                    trailing={count(countValues('sizes'))}
                />
                <Row
                    about="Single pieces of Discord, down to each style"
                    icon="PuzzlePieceIcon"
                    label="Parts"
                    onPress={() =>
                        nav.open(nav => <PartsPage id={id} nav={nav} />)
                    }
                    trailing={count(parts)}
                />
                <Row
                    about="A picture behind the messages"
                    icon="ImageIcon"
                    label="Chat background"
                    onPress={() =>
                        nav.open(nav => <ChatPage id={id} nav={nav} />)
                    }
                    trailing={theme.chat.image ? 'On' : undefined}
                />
            </Design.TableRowGroup>
        </>
    )
}
