import { describe, expect, it } from 'vitest'
import { leafProps, touching, viewProps, wraps } from '../style'

describe('rows that wrap', () => {
    it('knows a row that puts its children on a next row', () => {
        expect(wraps({ flexDirection: 'row', flexWrap: 'wrap' })).toBe(true)
        expect(wraps({ flexDirection: 'row-reverse', flexWrap: 'wrap' })).toBe(
            true,
        )
    })

    it('leaves a row that keeps its children in one line as it is', () => {
        expect(wraps({ flexDirection: 'row' })).toBe(false)
        expect(wraps({ flexDirection: 'row', flexWrap: 'nowrap' })).toBe(false)
    })

    it('leaves a column as it is, as Phoenix wraps only rows', () => {
        expect(wraps({ flexWrap: 'wrap' })).toBe(false)
        expect(wraps({ flexDirection: 'column', flexWrap: 'wrap' })).toBe(false)
    })

    it('gives both gaps of a wrapping row where they differ', () => {
        const props = viewProps(
            {
                flexDirection: 'row',
                flexWrap: 'wrap',
                columnGap: 4,
                rowGap: 12,
            },
            'column',
        )

        expect(props.gapX).toBe(4)
        expect(props.gapY).toBe(12)
        expect(props.gap).toBeUndefined()
    })

    it('gives the gap between the rows alone', () => {
        const props = viewProps(
            { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
            'column',
        )

        expect(props.gapY).toBe(12)
        expect(props.gapX).toBeUndefined()
        expect(props.gap).toBeUndefined()
    })

    it('gives one gap where both are the same', () => {
        const props = viewProps(
            { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
            'column',
        )

        expect(props.gap).toBe(6)
        expect(props.gapX).toBeUndefined()
        expect(props.gapY).toBeUndefined()
    })

    it('keeps only the gap along a row that does not wrap', () => {
        const props = viewProps(
            { flexDirection: 'row', columnGap: 4, rowGap: 12 },
            'column',
        )

        expect(props.gap).toBe(4)
        expect(props.gapX).toBeUndefined()
        expect(props.gapY).toBeUndefined()
    })
})

describe('touches', () => {
    it('knows the values that Phoenix knows', () => {
        expect(touching('none')).toBe('none')
        expect(touching('box-only')).toBe('box-only')
    })

    it('leaves out the values that Phoenix does not know', () => {
        expect(touching('auto')).toBeUndefined()
        expect(touching('box-none')).toBeUndefined()
        expect(touching(undefined)).toBeUndefined()
        expect(touching(true)).toBeUndefined()
    })

    it('takes them from the style of a view', () => {
        const off = viewProps({ opacity: 0.5, pointerEvents: 'none' }, 'column')
        expect(off.pointerEvents).toBe('none')
        expect(off.opacity).toBe(0.5)

        const plain = viewProps({ pointerEvents: 'box-none' }, 'column')
        expect('pointerEvents' in plain).toBe(false)
    })

    it('takes them from the style of a view without children', () => {
        expect(leafProps({ pointerEvents: 'none' }, 'row').pointerEvents).toBe(
            'none',
        )
    })
})

describe('sizes', () => {
    it('takes a width as a share of the parent', () => {
        expect(viewProps({ width: '48.5%' }, 'column').width).toBe('48.5%')
        expect(leafProps({ width: '30%' }, 'row').width).toBe('30%')
    })

    it('fills the parent with all of it', () => {
        expect(viewProps({ width: '100%' }, 'column').width).toBe('fill')
        expect(viewProps({ height: '100%' }, 'column').height).toBe('fill')
    })

    it('keeps a size in points', () => {
        const props = viewProps({ width: 40, height: 24 }, 'column')
        expect(props.width).toBe(40)
        expect(props.height).toBe(24)
    })

    it('leaves out a height as a share, which Phoenix does not know', () => {
        expect('height' in viewProps({ height: '50%' }, 'column')).toBe(false)
    })

    it('leaves out what is no size', () => {
        expect('width' in viewProps({ width: 'auto' }, 'column')).toBe(false)
        expect('width' in viewProps({ width: '50' }, 'column')).toBe(false)
        expect('width' in viewProps({ width: '-5%' }, 'column')).toBe(false)
    })
})
