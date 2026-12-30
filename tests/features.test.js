'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SatoriHighlighter = require(path.join(ROOT, 'js/highlighter.js'));
const SatoriRanking = require(path.join(ROOT, 'js/ranking.js'));
const SatoriProblems = require(path.join(ROOT, 'js/problems.js'));
const SatoriResultsList = require(path.join(ROOT, 'js/results-list.js'));
const SatoriSubmit = require(path.join(ROOT, 'js/submit.js'));

describe('highlighter.js', () => {
    it('normalizes language aliases', () => {
        assert.equal(SatoriHighlighter.normalizeLanguage('c++'), 'cpp');
        assert.equal(SatoriHighlighter.normalizeLanguage('HPP'), 'cpp');
        assert.equal(SatoriHighlighter.normalizeLanguage('py3'), 'python');
        assert.equal(SatoriHighlighter.normalizeLanguage('asm'), 'x86asm');
        assert.equal(SatoriHighlighter.normalizeLanguage('rs'), 'rust');
        assert.equal(SatoriHighlighter.normalizeLanguage('pas'), 'pascal');
        assert.equal(SatoriHighlighter.normalizeLanguage('hs'), 'haskell');
        assert.equal(SatoriHighlighter.normalizeLanguage('ts'), 'js');
        assert.equal(SatoriHighlighter.normalizeLanguage('sql'), 'sql');
        assert.equal(SatoriHighlighter.normalizeLanguage('unknown'), 'generic');
    });

    it('performs lossless round-trip tokenization across supported languages', () => {
        const samples = [
            [
                'cpp',
                '#include <bits/stdc++.h>\n// comment\nint main() {\n    std::vector<int> v = {1, 0xFF, 0b1010};\n    return 0; /* block */\n}\n',
            ],
            [
                'python',
                '@decorator\ndef fib(n):\n    """doc"""\n    # comment\n    return True if n <= 1 else fib(n - 1)\n',
            ],
            [
                'sql',
                '-- query\nSELECT COUNT(*) FROM users WHERE active = TRUE;\n',
            ],
            [
                'x86asm',
                '.text\nmain:\n    mov rax, 0x10 ; comment\n    ret\n',
            ],
            [
                'java',
                '@Override\npublic class Main {\n    public static void main(String[] args) { int x = 42; }\n}\n',
            ],
            [
                'rust',
                'fn main() {\n    let v: Vec<i32> = Vec::new();\n    let ok = true;\n}\n',
            ],
            [
                'pascal',
                'program Test;\nbegin\n  // hi\n  writeln(\'ok\');\nend.\n',
            ],
            [
                'haskell',
                '{- block -}\nmodule Main where\nmain = putStrLn "hi" -- line\n',
            ],
            [
                'js',
                'const msg = `hello\nworld`;\nexport function f(x) { return x ?? null; }\n',
            ],
        ];

        for (const [lang, source] of samples) {
            const tokens = SatoriHighlighter.tokenize(source, lang);
            const reconstructed = tokens.map((t) => t.value).join('');
            assert.equal(
                reconstructed,
                source,
                `Lossless round-trip failed for language "${lang}"`,
            );
            assert.ok(
                tokens.some((t) => t.type === 'keyword' || t.type === 'meta'),
                `Expected syntax tokens for language "${lang}"`,
            );
        }
    });

    it('splits multi-line tokens cleanly into per-line arrays', () => {
        const tokens = SatoriHighlighter.tokenize(
            '/* line1\nline2 */\nint x = 1;\n',
            'cpp',
        );
        const lines = SatoriHighlighter.splitTokensByLine(tokens);
        assert.equal(lines.length, 3);
        assert.equal(lines[0][0].type, 'comment');
        assert.equal(lines[1][0].type, 'comment');
        assert.equal(lines[2][0].type, 'type');
    });

    it('tokenizes 30,000 # characters in linear time (<100ms) and caps oversized highlightElement input', () => {
        const hostile = 'a' + '#'.repeat(30000);
        const start = performance.now();
        const tokens = SatoriHighlighter.tokenize(hostile, 'cpp');
        const elapsed = performance.now() - start;
        assert.ok(
            elapsed < 100,
            `Expected O(N) tokenization <100ms, took ${elapsed.toFixed(1)}ms`,
        );
        assert.equal(tokens.map((t) => t.value).join(''), hostile);

        // Oversized code block falls back to plain text without building DOM table
        const huge = 'x'.repeat(SatoriHighlighter.MAX_HIGHLIGHT_CHARS + 10);
        let removedHljs = false;
        const mockBlock = {
            textContent: huge,
            classList: {
                remove(cls) {
                    if (cls === 'hljs') {
                        removedHljs = true;
                    }
                },
                add() {
                    throw new Error('Should not highlight oversized block');
                },
            },
            replaceChildren() {
                throw new Error('Should not build table for oversized block');
            },
        };
        SatoriHighlighter.highlightElement(mockBlock, 'cpp');
        assert.equal(removedHljs, true);
        assert.equal(mockBlock.textContent, huge);
    });
});

describe('ranking.js', () => {
    it('parses Satori point strings and order values accurately', () => {
        assert.equal(SatoriRanking.findPointNumber('-'), -Infinity);
        assert.equal(SatoriRanking.findPointNumber(''), null);
        assert.equal(SatoriRanking.findPointNumber('100'), 100);
        assert.equal(SatoriRanking.findPointNumber('42.5'), 42.5);
        assert.equal(SatoriRanking.findPointNumber('(5)'), -995);
        assert.equal(SatoriRanking.findPointNumber('0.00 (1.00)'), 0);

        // Score order value is negated so ascending sort puts highest score first
        assert.ok(
            SatoriRanking.getScoreOrderValue('100') <
                SatoriRanking.getScoreOrderValue('50'),
        );
        assert.ok(
            SatoriRanking.getScoreOrderValue('0') <
                SatoriRanking.getScoreOrderValue('(10)'),
        );
        assert.ok(
            SatoriRanking.getScoreOrderValue('(10)') <
                SatoriRanking.getScoreOrderValue('-'),
        );
    });

    it('sorts Polish names with locale collation and numeric ranks naturally', () => {
        assert.equal(SatoriRanking.detectColumnType('Rank', ['1', '2']), 'rank');
        assert.equal(
            SatoriRanking.detectColumnType('Name', ['Jan', 'Anna']),
            'string',
        );
        assert.equal(
            SatoriRanking.detectColumnType('Score', ['100', '50']),
            'score',
        );

        // Polish collation: Ć comes before D, Ł comes before M
        assert.ok(
            SatoriRanking.compareCellValues('Ćwik', 'Dąbrowski', 'string') < 0,
        );
        assert.ok(
            SatoriRanking.compareCellValues('Łukasz', 'Marek', 'string') < 0,
        );

        // Numeric rank order: 2 before 10
        assert.ok(SatoriRanking.compareCellValues('2', '10', 'rank') < 0);
        // Score order: 100 before 50
        assert.ok(SatoriRanking.compareCellValues('100', '50', 'score') < 0);
    });

    it('supports diacritic-insensitive multi-token search including Polish ł/Ł', () => {
        const michal = SatoriRanking.normalizeSearchText('Michał Żółkiewicz');
        const lukasz = SatoriRanking.normalizeSearchText('Łukasz Nowak');

        assert.equal(
            SatoriRanking.matchesSearchQuery(michal, 'michal zolk'),
            true,
        );
        assert.equal(SatoriRanking.matchesSearchQuery(lukasz, 'lukasz'), true);
        assert.equal(SatoriRanking.matchesSearchQuery(lukasz, 'jan'), false);
    });

    it('serializes CSV according to RFC-4180 and builds safe filenames', () => {
        assert.equal(SatoriRanking.escapeCsvField('plain'), 'plain');
        assert.equal(
            SatoriRanking.escapeCsvField('a, "b"\nc'),
            '"a, ""b""\nc"',
        );

        const csv = SatoriRanking.serializeToCsv(
            ['Rank', 'Name', 'Score'],
            [
                ['1', 'Kowalski, Jan', '100'],
                ['2', 'Anna "A" Nowak', '80'],
            ],
        );
        assert.equal(
            csv,
            'Rank,Name,Score\r\n1,"Kowalski, Jan",100\r\n2,"Anna ""A"" Nowak",80',
        );

        assert.equal(
            SatoriRanking.buildCsvFilename('/contest/42/ranking/7'),
            'ranking-42-7.csv',
        );
    });

    it('neutralizes CSV spreadsheet formula injection while preserving dashes and negative numbers', () => {
        // Standalone dash and plain negative numbers remain untouched
        assert.equal(SatoriRanking.escapeCsvField('-'), '-');
        assert.equal(SatoriRanking.escapeCsvField('-10'), '-10');
        assert.equal(SatoriRanking.escapeCsvField('-0.5'), '-0.5');

        // Formula prefixes neutralized with leading single quote
        assert.equal(SatoriRanking.escapeCsvField('=1+1'), "'=1+1");
        assert.equal(SatoriRanking.escapeCsvField('+2+3'), "'+2+3");
        assert.equal(SatoriRanking.escapeCsvField('@SUM(A1:A2)'), "'@SUM(A1:A2)");
        assert.equal(SatoriRanking.escapeCsvField('-1+1'), "'-1+1");
        assert.equal(SatoriRanking.escapeCsvField('\t=cmd'), "'\t=cmd");
        assert.equal(SatoriRanking.escapeCsvField(' =HYPERLINK("x","y")'), '"\' =HYPERLINK(""x"",""y"")"');
        assert.equal(SatoriRanking.escapeCsvField('\r+1'), '"\'\r+1"');
    });
});

describe('problems.js', () => {
    it('maps status strings to priority ordering and normalizes search text', () => {
        assert.equal(
            SatoriProblems.classifyStatus('QUE'),
            SatoriProblems.STATUS_QUE,
        );
        assert.equal(
            SatoriProblems.classifyStatus('OK'),
            SatoriProblems.STATUS_OK,
        );
        assert.equal(
            SatoriProblems.classifyStatus('100 / 100'),
            SatoriProblems.STATUS_OK,
        );
        assert.equal(
            SatoriProblems.classifyStatus('INT'),
            SatoriProblems.STATUS_INT,
        );
        assert.equal(
            SatoriProblems.classifyStatus('TLE'),
            SatoriProblems.STATUS_ERR,
        );
        assert.equal(
            SatoriProblems.classifyStatus(''),
            SatoriProblems.STATUS_NONE,
        );

        // Priority order: QUE < OK < INT < ERR < NONE
        assert.ok(SatoriProblems.STATUS_QUE < SatoriProblems.STATUS_OK);
        assert.ok(SatoriProblems.STATUS_OK < SatoriProblems.STATUS_INT);
        assert.ok(SatoriProblems.STATUS_INT < SatoriProblems.STATUS_ERR);
        assert.ok(SatoriProblems.STATUS_ERR < SatoriProblems.STATUS_NONE);

        assert.equal(
            SatoriProblems.normalizeSearchText('Zadanie: Ścieżki w Łódzkiem'),
            'zadanie: sciezki w lodzkiem',
        );
    });

    it('handles __proto__, toString, and constructor problem codes safely in parseResultsStatusesFromDocument', () => {
        const makeRow = (code, status) => ({
            querySelectorAll: () => [{ textContent: '1' }, { textContent: code }],
            querySelector: () => ({ textContent: status }),
        });
        const mockDoc = {
            querySelectorAll: () => [
                makeRow('toString', 'OK'),
                makeRow('constructor', 'TLE'),
                makeRow('__proto__', 'QUE'),
                makeRow('toString', 'WA'),
            ],
        };

        const statuses =
            SatoriProblems.parseResultsStatusesFromDocument(mockDoc);
        assert.equal(Object.getPrototypeOf(statuses), null);
        assert.equal(statuses.toString, SatoriProblems.STATUS_OK);
        assert.equal(statuses.constructor, SatoriProblems.STATUS_ERR);
        assert.equal(statuses['__proto__'], SatoriProblems.STATUS_QUE);
        assert.equal(Number.isNaN(statuses.toString), false);
    });

    it('computes per-category hide/show solved targets accurately', () => {
        const statuses = Object.assign(Object.create(null), {
            A: SatoriProblems.STATUS_OK,
            B: SatoriProblems.STATUS_ERR,
            C: SatoriProblems.STATUS_OK,
        });

        // No solved hidden yet -> hides A and C
        assert.deepEqual(
            SatoriProblems.computeSolvedToggleTargets(
                ['A', 'B', 'C'],
                statuses,
                new Set(),
            ),
            { action: 'hide', targets: ['A', 'C'], solvedCount: 2 },
        );

        // One solved already hidden -> hides remaining visible solved (C)
        assert.deepEqual(
            SatoriProblems.computeSolvedToggleTargets(
                ['A', 'B', 'C'],
                statuses,
                new Set(['A']),
            ),
            { action: 'hide', targets: ['C'], solvedCount: 2 },
        );

        // All solved already hidden -> toggles to show A and C
        assert.deepEqual(
            SatoriProblems.computeSolvedToggleTargets(
                ['A', 'B', 'C'],
                statuses,
                new Set(['A', 'C']),
            ),
            { action: 'show', targets: ['A', 'C'], solvedCount: 2 },
        );

        // No solved problems in category -> none
        assert.deepEqual(
            SatoriProblems.computeSolvedToggleTargets(
                ['B'],
                statuses,
                new Set(),
            ),
            { action: 'none', targets: [], solvedCount: 0 },
        );
    });
});

describe('results-list.js LCS side-by-side diff', () => {
    it('computes identical, modified, added, deleted, and CRLF-normalized diffs', () => {
        const same = SatoriResultsList.computeSideBySideDiff(
            'a\r\nb\r\nc',
            'a\nb\nc',
        );
        assert.equal(same.added, 0);
        assert.equal(same.removed, 0);
        assert.equal(same.rows.length, 3);
        assert.ok(same.rows.every((r) => r.type === 'eq'));

        const changed = SatoriResultsList.computeSideBySideDiff(
            'head\nold1\ntail',
            'head\nnew1\nnew2\ntail',
        );
        assert.equal(changed.removed, 1);
        assert.equal(changed.added, 2);
        assert.equal(changed.rows.length, 4);
        assert.deepEqual(changed.rows[0], {
            leftNum: 1,
            leftText: 'head',
            rightNum: 1,
            rightText: 'head',
            type: 'eq',
        });
        assert.deepEqual(changed.rows[1], {
            leftNum: 2,
            leftText: 'old1',
            rightNum: 2,
            rightText: 'new1',
            type: 'mod',
        });
        assert.deepEqual(changed.rows[2], {
            leftNum: null,
            leftText: '',
            rightNum: 3,
            rightText: 'new2',
            type: 'add',
        });
        assert.deepEqual(changed.rows[3], {
            leftNum: 3,
            leftText: 'tail',
            rightNum: 4,
            rightText: 'tail',
            type: 'eq',
        });

        const pureDelete = SatoriResultsList.computeSideBySideDiff('x\ny', '');
        assert.equal(pureDelete.removed, 2);
        assert.equal(pureDelete.added, 0);
        assert.ok(pureDelete.rows.every((r) => r.type === 'del'));

        // Diff row cap protects DOM rendering on huge submissions
        const manyLines = Array.from(
            { length: SatoriResultsList.MAX_DIFF_ROWS + 500 },
            (_, i) => ({ type: 'eq', leftNum: i + 1, leftText: 'a' }),
        );
        const capped = SatoriResultsList.capDiffRows(manyLines);
        assert.equal(capped.truncated, true);
        assert.equal(capped.visibleRows.length, SatoriResultsList.MAX_DIFF_ROWS);
        assert.equal(capped.totalRows, SatoriResultsList.MAX_DIFF_ROWS + 500);
    });

    it('summarizes and filters results-list statuses including dynamic verdict chips', () => {
        const SatoriCommon = require(path.join(ROOT, 'js/common.js'));
        const summary = SatoriResultsList.summarizeResultStatuses(
            ['OK', 'TLE', 'WA', 'TLE', 'QUE', 'RTE', 'INT', '100 / 100'],
            SatoriCommon.classifyStatus,
        );
        assert.equal(summary.total, 8);
        assert.equal(summary.okCount, 2);
        assert.equal(summary.queCount, 1);
        assert.equal(summary.errCount, 5);
        assert.deepEqual(summary.distinct, [
            { label: 'TLE', count: 2 },
            { label: 'INT', count: 1 },
            { label: 'RTE', count: 1 },
            { label: 'WA', count: 1 },
        ]);

        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'OK',
                'all',
                SatoriCommon.classifyStatus,
            ),
            true,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                '100 / 100',
                'ok',
                SatoriCommon.classifyStatus,
            ),
            true,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'TLE',
                'ok',
                SatoriCommon.classifyStatus,
            ),
            false,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'QUE',
                'que',
                SatoriCommon.classifyStatus,
            ),
            true,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'RTE',
                'err',
                SatoriCommon.classifyStatus,
            ),
            true,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'TLE',
                'exact:TLE',
                SatoriCommon.classifyStatus,
            ),
            true,
        );
        assert.equal(
            SatoriResultsList.matchesResultStatusFilter(
                'WA',
                'exact:TLE',
                SatoriCommon.classifyStatus,
            ),
            false,
        );
    });
});

describe('submit.js helpers', () => {
    it('detects language extensions from pasted code', () => {
        assert.equal(
            SatoriSubmit.detectLanguageExtension(
                '#include <iostream>\nint main() {}',
            ),
            'cpp',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('def solve():\n    return 1'),
            'py',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('import sys\nprint(sys.argv)'),
            'py',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('public class Solution {}'),
            'java',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('fn main() { println!("a"); }'),
            'rs',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('package main\nfunc main() {}'),
            'go',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('SELECT id FROM problems;'),
            'sql',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('CREATE TABLE t (x INT);'),
            'sql',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('section .text\nglobal _start'),
            'asm',
        );
        assert.equal(
            SatoriSubmit.detectLanguageExtension('just some plain notes'),
            null,
        );

        // No quadratic ReDoS on 30,000 newlines (<100ms)
        const hostileNewlines = '\n'.repeat(30000) + 'x';
        const start = performance.now();
        assert.equal(SatoriSubmit.detectLanguageExtension(hostileNewlines), null);
        const elapsed = performance.now() - start;
        assert.ok(
            elapsed < 100,
            `Expected detectLanguageExtension <100ms, took ${elapsed.toFixed(1)}ms`,
        );
    });

    it('parses and sanitizes configurable quick extensions with default fallback', () => {
        assert.deepEqual(
            SatoriSubmit.parseQuickExtensions('c, .CPP, py, bad!ext, py, go'),
            ['c', 'cpp', 'py', 'go'],
        );
        assert.deepEqual(
            SatoriSubmit.parseQuickExtensions(''),
            SatoriSubmit.DEFAULT_QUICK_EXTENSIONS,
        );
        assert.deepEqual(
            SatoriSubmit.parseQuickExtensions('!!!, ...'),
            SatoriSubmit.DEFAULT_QUICK_EXTENSIONS,
        );
    });
});
