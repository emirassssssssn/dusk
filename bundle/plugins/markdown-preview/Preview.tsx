import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Stores } from '@duskcord/discord/flux'
import { Text, View } from 'react-native'
import { formatTime } from './time'
import type { ReactNode } from 'react'
import type { TextStyle } from 'react-native'
import type { Block, Inline } from './parse'

/** Discord's fonts. Android has one font for each weight. */
const Fonts = {
    bold: 'ggsans-Bold, NotoSans-Bold',
    italic: 'ggsans-NormalItalic, NotoSans-NormalItalic',
    code: 'ggmono-Normal, SourceCodePro-Normal',
}

interface Look {
    bold?: boolean
    italic?: boolean
    underline?: boolean
    strike?: boolean
    code?: boolean
}

interface UsedStores {
    UserStore?: {
        getUser(
            id: string,
        ): { username: string; globalName?: string | null } | undefined
    }
    ChannelStore?: { getChannel(id: string): { name?: string } | undefined }
}

const createStyles = () => {
    // Missing colors only lose their color, instead of the whole preview
    const colors: Record<string, any> = Tokens.default.colors ?? {}
    return Design.createStyles({
        code: {
            backgroundColor: colors.BACKGROUND_CODE,
            color: colors.TEXT_CODE,
        },
        codeBlock: {
            backgroundColor: colors.BACKGROUND_CODE,
            borderColor: colors.BORDER_SUBTLE,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 8,
        },
        codeBlockText: {
            color: colors.TEXT_DEFAULT,
            fontFamily: Fonts.code,
            fontSize: 13,
            lineHeight: 18,
        },
        language: {
            color: colors.TEXT_MUTED,
            fontFamily: Fonts.code,
            fontSize: 11,
            marginBottom: 4,
        },
        quoteBar: {
            width: 4,
            borderRadius: 2,
            backgroundColor: colors.BACKGROUND_MOD_STRONG,
        },
        link: { color: colors.TEXT_LINK },
        mention: {
            color: colors.MENTION_FOREGROUND,
            backgroundColor: colors.MENTION_BACKGROUND,
        },
        spoiler: { backgroundColor: colors.SPOILER_REVEALED_BACKGROUND },
        time: { backgroundColor: colors.BACKGROUND_MOD_NORMAL },
        muted: { color: colors.TEXT_MUTED },
    })
}
let useStyles: ReturnType<typeof createStyles> | undefined

type Styles = ReturnType<NonNullable<typeof useStyles>>

/** The font and lines for text inside all of these formats. */
function styleFor(look: Look): TextStyle {
    const style: TextStyle = {}
    if (look.code) style.fontFamily = Fonts.code
    else if (look.bold) {
        style.fontFamily = Fonts.bold
        if (look.italic) style.fontStyle = 'italic'
    } else if (look.italic) style.fontFamily = Fonts.italic

    const lines = [
        look.underline && 'underline',
        look.strike && 'line-through',
    ].filter(Boolean)
    if (lines.length)
        style.textDecorationLine = lines.join(
            ' ',
        ) as TextStyle['textDecorationLine']
    return style
}

export function describeMention(node: Inline & { type: 'mention' }): string {
    const { UserStore, ChannelStore } = Stores as UsedStores
    switch (node.kind) {
        case 'everyone':
            return `@${node.id}`
        case 'user': {
            const user = UserStore?.getUser(node.id)
            return `@${user ? user.globalName || user.username : 'unknown-user'}`
        }
        case 'channel': {
            const name = ChannelStore?.getChannel(node.id)?.name
            return name ? `#${name}` : '#unknown'
        }
        default:
            return '@role'
    }
}

function renderInline(
    nodes: Inline[],
    look: Look,
    styles: Styles,
    key: string,
): ReactNode[] {
    return nodes.map((node, i): ReactNode => {
        const id = `${key}.${i}`
        switch (node.type) {
            case 'text':
                return node.text
            case 'bold':
            case 'italic':
            case 'underline':
            case 'strike': {
                const next = { ...look, [node.type]: true }
                return (
                    <Text key={id} style={styleFor(next)}>
                        {renderInline(node.children, next, styles, id)}
                    </Text>
                )
            }
            case 'spoiler':
                return (
                    <Text key={id} style={[styleFor(look), styles.spoiler]}>
                        {renderInline(node.children, look, styles, id)}
                    </Text>
                )
            case 'link':
                return (
                    <Text key={id} style={[styleFor(look), styles.link]}>
                        {renderInline(node.children, look, styles, id)}
                    </Text>
                )
            case 'code':
                return (
                    <Text
                        key={id}
                        style={[styleFor({ ...look, code: true }), styles.code]}
                    >
                        {` ${node.text} `}
                    </Text>
                )
            case 'mention':
                return (
                    <Text key={id} style={styles.mention}>
                        {describeMention(node)}
                    </Text>
                )
            case 'emoji':
                return (
                    <Text key={id} style={styles.muted}>
                        {`:${node.name}:`}
                    </Text>
                )
            case 'time':
                return (
                    <Text key={id} style={styles.time}>
                        {formatTime(node.seconds, node.style)}
                    </Text>
                )
        }
    })
}

const HeadingVariants = {
    1: 'heading-xl/bold',
    2: 'heading-lg/bold',
    3: 'heading-md/bold',
} as const

function renderBlocks(
    blocks: Block[],
    styles: Styles,
    key: string,
): ReactNode[] {
    return blocks.map((block, i): ReactNode => {
        const id = `${key}.${i}`
        switch (block.type) {
            case 'paragraph':
                return (
                    <Design.Text
                        color="text-default"
                        key={id}
                        variant="text-md/normal"
                    >
                        {renderInline(block.children, {}, styles, id)}
                    </Design.Text>
                )
            case 'heading':
                return (
                    <Design.Text
                        color="text-strong"
                        key={id}
                        variant={HeadingVariants[block.level]}
                    >
                        {renderInline(
                            block.children,
                            { bold: true },
                            styles,
                            id,
                        )}
                    </Design.Text>
                )
            case 'subtext':
                return (
                    <Design.Text
                        color="text-muted"
                        key={id}
                        variant="text-xs/normal"
                    >
                        {renderInline(block.children, {}, styles, id)}
                    </Design.Text>
                )
            case 'quote':
                return (
                    <View key={id} style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={styles.quoteBar} />
                        <View style={{ flex: 1, gap: 4 }}>
                            {renderBlocks(block.children, styles, id)}
                        </View>
                    </View>
                )
            case 'list':
                return (
                    <View key={id} style={{ gap: 2 }}>
                        {block.items.map((item, n) => (
                            <View
                                key={`${id}.${n}`}
                                style={{ flexDirection: 'row', gap: 6 }}
                            >
                                <Design.Text
                                    color="text-muted"
                                    variant="text-md/normal"
                                >
                                    {block.ordered
                                        ? `${block.start + n}.`
                                        : '•'}
                                </Design.Text>
                                <View style={{ flex: 1 }}>
                                    {renderBlocks(item, styles, `${id}.${n}`)}
                                </View>
                            </View>
                        ))}
                    </View>
                )
            case 'codeBlock':
                return (
                    <View key={id} style={styles.codeBlock}>
                        {!!block.language && (
                            <Text style={styles.language}>
                                {block.language}
                            </Text>
                        )}
                        <Text style={styles.codeBlockText}>{block.text}</Text>
                    </View>
                )
        }
    })
}

/** The message as Discord would show it. */
export default function Rendered({ blocks }: { blocks: Block[] }) {
    useStyles ??= createStyles()
    const styles = useStyles()
    return <View style={{ gap: 6 }}>{renderBlocks(blocks, styles, 'b')}</View>
}
