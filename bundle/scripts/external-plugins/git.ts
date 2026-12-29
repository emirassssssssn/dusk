import { execFileSync } from 'child_process'

const DayRegex = /^\d{4}-\d{2}-\d{2}$/

/**
 * The day that the files in {@link dir} last changed in git, such as `2026-12-26`, for the store's order by newest.
 * Nothing outside of git. A shallow clone only knows its last commit, so the workflow fetches every commit.
 */
export function lastChangeOf(dir: string): string | undefined {
    try {
        const day = execFileSync(
            'git',
            ['log', '-1', '--format=%cs', '--', '.'],
            { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        ).trim()
        return DayRegex.test(day) ? day : undefined
    } catch {
        return undefined
    }
}
