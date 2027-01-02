import { describe, expect, it } from 'vitest'
import { foreignProps } from '../foreign'

describe('styles for the views that Phoenix draws itself', () => {
    it('gives nothing for an empty style', () => {
        expect(foreignProps({})).toEqual({ box: {}, text: {}, image: {} })
    })

    it('takes how a view looks', () => {
        const { box } = foreignProps({
            backgroundColor: '#11223344',
            opacity: 0.5,
            width: 40,
            height: '100%',
            minWidth: 10,
            maxHeight: 90,
            elevation: 3,
            transform: [{ translateX: 4 }, { scale: 2 }, { rotate: '90deg' }],
        })

        expect(box).toEqual({
            background: 0x44112233,
            opacity: 0.5,
            width: 40,
            height: 'fill',
            minWidth: 10,
            maxHeight: 90,
            elevation: 3,
            translateX: 4,
            scaleX: 2,
            scaleY: 2,
            rotation: 90,
        })
    })

    it('leaves out where a view sits among its neighbors', () => {
        const { box, text } = foreignProps({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-end',
            justifyContent: 'center',
            position: 'absolute',
            top: 4,
            left: 4,
            gap: 8,
            pointerEvents: 'none',
        })

        expect(box).toEqual({})
        expect(text).toEqual({})
    })

    it('hides a view, and shows it again', () => {
        expect(foreignProps({ display: 'none' }).box).toEqual({ hidden: true })
        expect(foreignProps({ display: 'flex' }).box).toEqual({ hidden: false })
        expect(foreignProps({ overflow: 'hidden' }).box).toEqual({ clip: true })
        expect(foreignProps({ overflow: 'visible' }).box).toEqual({
            clip: false,
        })
    })

    it('names only the sides that the style sets', () => {
        expect(foreignProps({ paddingLeft: 4, paddingBottom: 8 }).box).toEqual({
            padding: [4, null, null, 8],
        })
        expect(foreignProps({ marginTop: 2 }).box).toEqual({
            margin: [null, 2, null, null],
        })
        expect(
            foreignProps({ padding: 6, paddingRight: 1, marginHorizontal: 3 })
                .box,
        ).toEqual({ padding: [6, 6, 1, 6], margin: [3, null, 3, null] })
        // The sides as React Native names them for the direction of the text
        expect(foreignProps({ paddingStart: 5, paddingEnd: 7 }).box).toEqual({
            padding: [5, null, 7, null],
        })
    })

    it('gives one number for corners that agree, and each corner too', () => {
        expect(foreignProps({ borderRadius: 8 }).box).toEqual({
            radius: 8,
            radiusTopLeft: 8,
            radiusTopRight: 8,
            radiusBottomLeft: 8,
            radiusBottomRight: 8,
        })
        expect(
            foreignProps({
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
                borderBottomLeftRadius: 4,
                borderBottomRightRadius: 4,
            }).box.radius,
        ).toBe(4)
    })

    it('gives only the corners that the style sets where they differ', () => {
        expect(
            foreignProps({ borderTopLeftRadius: 4, borderTopRightRadius: 6 })
                .box,
        ).toEqual({ radiusTopLeft: 4, radiusTopRight: 6 })
    })

    it('draws one border where all sides agree, and else the sides of it', () => {
        const sides = (width: number, color: string) => ({
            borderTopWidth: width,
            borderRightWidth: width,
            borderBottomWidth: width,
            borderLeftWidth: width,
            borderTopColor: color,
            borderRightColor: color,
            borderBottomColor: color,
            borderLeftColor: color,
        })

        expect(foreignProps(sides(2, '#ff0000')).box).toEqual({
            borderWidth: 2,
            borderColor: 0xffff0000,
        })
        expect(
            foreignProps({ borderWidth: 1, borderColor: '#00ff00' }).box,
        ).toEqual({ borderWidth: 1, borderColor: 0xff00ff00 })
        expect(
            foreignProps({ ...sides(2, '#ff0000'), borderTopWidth: 0 }).box,
        ).toEqual({ borderSides: [0, 2, 2, 2], borderColor: 0xffff0000 })
        // The view keeps the sides that the style leaves alone
        expect(foreignProps({ borderLeftWidth: 2 }).box).toEqual({
            borderSides: [null, null, null, 2],
        })
    })

    it('gives the whole border the color of the first side that shows', () => {
        expect(
            foreignProps({
                borderTopWidth: 0,
                borderTopColor: '#0000ff',
                borderLeftWidth: 3,
                borderLeftColor: '#ff0000',
            }).box,
        ).toEqual({
            borderSides: [0, null, null, 3],
            borderColor: 0xffff0000,
        })
        // A color alone, for a border that an earlier rule or Phoenix gave
        expect(foreignProps({ borderColor: '#00ff00' }).box).toEqual({
            borderColor: 0xff00ff00,
        })
    })

    it('keeps the look of text apart from the look of the box', () => {
        const { box, text, image } = foreignProps({
            color: '#ffffff',
            fontSize: 18,
            fontWeight: 'bold',
            lineHeight: 22,
            letterSpacing: 1,
            textAlign: 'center',
            fontFamily: 'monospace',
            fontStyle: 'italic',
            textDecorationLine: 'underline line-through',
            opacity: 1,
        })

        expect(box).toEqual({ opacity: 1 })
        expect(text).toEqual({
            color: 0xffffffff,
            fontSize: 18,
            fontWeight: 700,
            lineHeight: 22,
            lineHeightExact: true,
            letterSpacing: 1,
            textAlign: 'center',
            fontFamily: 'monospace',
            italic: true,
            underline: true,
            strike: true,
        })
        expect(image).toEqual({})
    })

    it('takes the look of text back', () => {
        expect(
            foreignProps({ fontStyle: 'normal', textDecorationLine: 'none' })
                .text,
        ).toEqual({ italic: false, underline: false, strike: false })
    })

    it('gives a tint to pictures', () => {
        expect(foreignProps({ tintColor: '#0000ff' })).toEqual({
            box: {},
            text: {},
            image: { tint: 0xff0000ff },
        })
    })

    it('leaves out what is no color and no number', () => {
        expect(
            foreignProps({
                backgroundColor: 'no color',
                opacity: Number.NaN,
                width: 'wide',
                paddingLeft: '4',
                borderRadius: Number.POSITIVE_INFINITY,
                tintColor: 'no color either',
            }),
        ).toEqual({ box: {}, text: {}, image: {} })
    })
})
