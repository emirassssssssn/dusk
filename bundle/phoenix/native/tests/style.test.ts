import { describe, expect, it } from 'vitest'
import { gradientOf, leafProps, touching, viewProps, wraps } from '../style'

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

describe('borders', () => {
    it('gives one width for a border around the view', () => {
        expect(
            viewProps({ borderWidth: 1, borderColor: '#ff0000' }, 'column'),
        ).toMatchObject({ borderWidth: 1, borderColor: 0xffff0000 })
    })

    it('gives the sides from the top on with the clock where they differ', () => {
        const props = viewProps(
            { borderLeftWidth: 3, borderLeftColor: '#ff0000' },
            'column',
        )
        expect(props).toMatchObject({
            borderSides: [0, 0, 0, 3],
            borderColor: 0xffff0000,
        })
        expect('borderWidth' in props).toBe(false)

        expect(
            viewProps(
                { borderWidth: 1, borderBottomWidth: 0, borderEndWidth: 2 },
                'column',
            ).borderSides,
        ).toEqual([1, 2, 0, 1])
    })

    it('gives nothing without a border', () => {
        const props = viewProps({ backgroundColor: '#000000' }, 'column')
        expect('borderWidth' in props).toBe(false)
        expect('borderSides' in props).toBe(false)
        expect('borderColor' in props).toBe(false)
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

describe('backgrounds that run from one color into another', () => {
    const Red = 0xffff0000
    const Blue = 0xff0000ff

    it('runs from left to right where CSS points sideways', () => {
        expect(gradientOf('linear-gradient(90deg, #f00, #00f)')).toEqual({
            colors: [Red, Blue],
            vertical: false,
        })
        expect(gradientOf('linear-gradient(to right, #f00, #00f)')).toEqual({
            colors: [Red, Blue],
            vertical: false,
        })
        // A run that points to a corner counts as sideways
        expect(gradientOf('linear-gradient(45deg, #f00, #00f)')?.vertical).toBe(
            false,
        )
    })

    it('runs from top to bottom where CSS points down or says nothing', () => {
        expect(gradientOf('linear-gradient(#f00, #00f)')).toEqual({
            colors: [Red, Blue],
            vertical: true,
        })
        expect(gradientOf('linear-gradient(0.5turn, #f00, #00f)')).toEqual({
            colors: [Red, Blue],
            vertical: true,
        })
    })

    it('turns the colors around for a run that points up or to the left', () => {
        expect(gradientOf('linear-gradient(to top, #f00, #00f)')).toEqual({
            colors: [Blue, Red],
            vertical: true,
        })
        expect(gradientOf('linear-gradient(270deg, #f00, #00f)')).toEqual({
            colors: [Blue, Red],
            vertical: false,
        })
    })

    it('reads colors with commas and stops with a place', () => {
        expect(
            gradientOf(
                'linear-gradient(90deg, rgba(255, 0, 0, 1) 0%, #00f 60%, rgb(255,0,0) 100%)',
            )?.colors,
        ).toEqual([Red, Blue, Red])
    })

    it('keeps the two ends of runs that lie on top of each other', () => {
        // The card at the top of the Duskcord page
        const run = gradientOf(
            'linear-gradient(166deg, rgba(201, 191, 230, 0.33), rgba(201, 191, 230, 0)), ' +
                'linear-gradient(45deg, rgba(243, 195, 172, 0), rgba(243, 195, 172, 0.5))',
        )

        expect(run).toEqual({
            colors: [0x54c9bfe6, 0x80f3c3ac],
            vertical: false,
        })
    })

    it('gives a view its run, and the axis only where it is not sideways', () => {
        const sideways = viewProps(
            {
                experimental_backgroundImage:
                    'linear-gradient(90deg, #f00, #00f)',
            },
            'column',
        )
        expect(sideways.backgroundGradient).toEqual([Red, Blue])
        expect('backgroundGradientAxis' in sideways).toBe(false)

        const down = viewProps(
            { backgroundImage: 'linear-gradient(#f00, #00f)' },
            'column',
        )
        expect(down.backgroundGradient).toEqual([Red, Blue])
        expect(down.backgroundGradientAxis).toBe('vertical')
    })

    it('leaves out what is no such background', () => {
        expect(gradientOf(undefined)).toBeUndefined()
        expect(gradientOf('url(a.png)')).toBeUndefined()
        expect(gradientOf('linear-gradient(90deg, #f00)')).toBeUndefined()
        expect('backgroundGradient' in viewProps({}, 'column')).toBe(false)
    })
})
