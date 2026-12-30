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
        assert.equal(SatoriHighlighter.normalizeLanguage('go'), 'go');
        assert.equal(SatoriHighlighter.normalizeLanguage('golang'), 'go');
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
                'go',
                'package main\n// greet\nfunc main() {\n    var x int = 42\n    s := `raw\nstring`\n    if x != 0 && s != "" { println(nil) }\n}\n',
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

    it('renders inline tokens for submit editor overlay without tables and enforces size cap', () => {
        const nodes = [];
        const makeFragment = () => ({
            children: [],
            appendChild(n) {
                this.children.push(n);
                return n;
            },
        });
        const mockDoc = {
            createDocumentFragment: makeFragment,
            createElement(tag) {
                return { tag, className: '', textContent: '' };
            },
            createTextNode(text) {
                return { text };
            },
        };
        const target = {
            ownerDocument: mockDoc,
            textContent: '',
            replaceChildren(frag) {
                nodes.length = 0;
                nodes.push(...frag.children);
            },
        };

        const res = SatoriHighlighter.renderTokensToElement(
            target,
            'func main() {\n',
            'go',
        );
        assert.deepEqual(res, { highlighted: true, truncated: false });
        assert.ok(nodes.some((n) => n.tag === 'span' && n.className === 'hljs-keyword' && n.textContent === 'func'));
        assert.equal(nodes.some((n) => n.tag === 'table'), false);
        // Trailing newline padded for <pre> overlay line height parity
        assert.equal(nodes[nodes.length - 1].text, '\n');

        // Exceeding MAX_INLINE_HIGHLIGHT_CHARS falls back cleanly to plain text
        const oversized = 'a'.repeat(
            SatoriHighlighter.MAX_INLINE_HIGHLIGHT_CHARS + 5,
        );
        const capRes = SatoriHighlighter.renderTokensToElement(
            target,
            oversized,
            'cpp',
        );
        assert.deepEqual(capRes, { highlighted: false, truncated: true });
        assert.equal(target.textContent, oversized);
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

        // Regression test: un-hiding ("Show solved") clears satori-enhancements-collapsed
        const classes = new Set();
        const mockRow = {
            classList: {
                toggle(cls, force) {
                    if (force) {
                        classes.add(cls);
                    } else {
                        classes.delete(cls);
                    }
                },
            },
        };
        SatoriProblems.applyRowHiddenVisibility(mockRow, true, true);
        assert.equal(classes.has('satori-enhancements-collapsed'), true);
        SatoriProblems.applyRowHiddenVisibility(mockRow, false, true);
        assert.equal(classes.has('satori-enhancements-collapsed'), false);

        // Dynamic table column count sums colSpan and skips our banner row
        const mockTbody = {
            querySelectorAll() {
                return [
                    {
                        children: [
                            { colSpan: 1 },
                            { colSpan: 1 },
                            { colSpan: 1 },
                            { colSpan: 4 },
                        ],
                    },
                    {
                        classList: { contains: (c) => c === 'se-hidden-problems-row' },
                        children: [{ colSpan: 99 }],
                    },
                    {
                        children: Array.from({ length: 7 }, () => ({ colSpan: 1 })),
                    },
                ];
            },
        };
        assert.equal(SatoriProblems.computeTableColumnCount(mockTbody), 7);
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

    it('supports 2/4-space tab indentation, Enter auto-indent, brace expansion, and smart } dedent', () => {
        assert.equal(SatoriSubmit.normalizeTabSize(2), 2);
        assert.equal(SatoriSubmit.normalizeTabSize('2'), 2);
        assert.equal(SatoriSubmit.normalizeTabSize(4), 4);
        assert.equal(SatoriSubmit.normalizeTabSize(99), 4);

        assert.equal(SatoriSubmit.extractLanguageFromFilename('sol.cpp'), 'cpp');
        assert.equal(SatoriSubmit.extractLanguageFromFilename('main.GO'), 'go');
        assert.equal(SatoriSubmit.extractLanguageFromFilename('Makefile'), null);

        assert.equal(
            SatoriSubmit.resolveSubmitHighlightLanguage('program.asm'),
            'x86asm',
        );
        assert.equal(
            SatoriSubmit.resolveSubmitHighlightLanguage('sol.py'),
            'py',
        );
        assert.equal(
            SatoriSubmit.resolveSubmitHighlightLanguage('Makefile'),
            'cpp',
        );
        assert.equal(SatoriSubmit.shouldRenderHighlightSync(1024), true);
        assert.equal(
            SatoriSubmit.shouldRenderHighlightSync(
                SatoriSubmit.SYNC_HIGHLIGHT_MAX_CHARS,
            ),
            true,
        );
        assert.equal(
            SatoriSubmit.shouldRenderHighlightSync(
                SatoriSubmit.SYNC_HIGHLIGHT_MAX_CHARS + 1,
            ),
            false,
        );

        const apply = (val, edit) =>
            val.slice(0, edit.replaceStart) +
            edit.replacement +
            val.slice(edit.replaceEnd);

        // Single-caret Tab with 2 spaces and 4 spaces
        const t2 = SatoriSubmit.computeTabEdit('x', 0, 0, false, 2);
        assert.equal(apply('x', t2), '  x');
        assert.equal(t2.nextStart, 2);

        const t4 = SatoriSubmit.computeTabEdit('x', 0, 0, false, 4);
        assert.equal(apply('x', t4), '    x');
        assert.equal(t4.nextStart, 4);

        // Multi-line Tab indent & Shift+Tab outdent (2-space)
        const multi = 'a\nb';
        const indentMulti = SatoriSubmit.computeTabEdit(multi, 0, 3, false, 2);
        assert.equal(apply(multi, indentMulti), '  a\n  b');
        const outdentMulti = SatoriSubmit.computeTabEdit(
            '  a\n  b',
            0,
            7,
            true,
            2,
        );
        assert.equal(apply('  a\n  b', outdentMulti), 'a\nb');

        // Enter preserves indentation and adds 1 indent unit after {, (, [, :
        const afterBrace = SatoriSubmit.computeEnterAutoIndent(
            '  if (x) {',
            10,
            10,
            2,
        );
        assert.equal(apply('  if (x) {', afterBrace), '  if (x) {\n    ');
        assert.equal(afterBrace.nextStart, 15);

        const afterColon = SatoriSubmit.computeEnterAutoIndent(
            'def f():',
            8,
            8,
            4,
        );
        assert.equal(apply('def f():', afterColon), 'def f():\n    ');

        // Expanding {|} places caret on indented middle line and aligns }
        const expand = SatoriSubmit.computeEnterAutoIndent(
            '  int main() {}',
            14,
            14,
            2,
        );
        assert.equal(
            apply('  int main() {}', expand),
            '  int main() {\n    \n  }',
        );
        assert.equal(expand.nextStart, 19);

        // Smart closing brace dedent on whitespace-only prefix
        const dedent4 = SatoriSubmit.computeClosingBraceDedent(
            '    ',
            4,
            4,
            4,
        );
        assert.equal(apply('    ', dedent4), '}');
        assert.equal(dedent4.nextStart, 1);

        const dedent2 = SatoriSubmit.computeClosingBraceDedent(
            '    ',
            4,
            4,
            2,
        );
        assert.equal(apply('    ', dedent2), '  }');
        assert.equal(dedent2.nextStart, 3);

        // Non-whitespace before caret does NOT trigger dedent
        assert.equal(
            SatoriSubmit.computeClosingBraceDedent('  x ', 4, 4, 2),
            null,
        );
    });

    it('filters and classifies submit problem chooser options with diacritic-insensitive search', () => {
        const SatoriCommon = require(path.join(ROOT, 'js/common.js'));

        assert.equal(SatoriSubmit.normalizeProblemChooserMode('native'), 'native');
        assert.equal(SatoriSubmit.normalizeProblemChooserMode('custom'), 'custom');
        assert.equal(SatoriSubmit.normalizeProblemChooserMode('invalid'), 'custom');

        assert.equal(
            SatoriSubmit.extractProblemCodeFromOption('A - Ścieżki w Łódzkiem'),
            'A',
        );
        assert.equal(
            SatoriSubmit.extractProblemCodeFromOption('Z1* - Magic Sequence'),
            'Z1*',
        );

        const options = [
            { value: '', label: '---------' },
            { value: '101', label: 'A - Ścieżki w Łódzkiem' },
            { value: '102', label: 'B - Wielomiany' },
            { value: '103', label: 'C - Grafy' },
        ];
        const statuses = Object.assign(Object.create(null), {
            A: 2, // STATUS_OK
            B: 4, // STATUS_ERR
        });

        const all = SatoriSubmit.filterProblemOptions(
            options,
            '',
            'all',
            statuses,
            SatoriCommon.normalizeSearchText,
        );
        assert.equal(all.length, 3);
        assert.equal(all[0].statusKind, 'ok');
        assert.equal(all[1].statusKind, 'err');
        assert.equal(all[2].statusKind, null);

        // Polish diacritic-insensitive search
        const polish = SatoriSubmit.filterProblemOptions(
            options,
            'sciezki lodz',
            'all',
            statuses,
            SatoriCommon.normalizeSearchText,
        );
        assert.deepEqual(
            polish.map((o) => o.value),
            ['101'],
        );

        // Unsolved filter excludes OK (A)
        const unsolved = SatoriSubmit.filterProblemOptions(
            options,
            '',
            'unsolved',
            statuses,
            SatoriCommon.normalizeSearchText,
        );
        assert.deepEqual(
            unsolved.map((o) => o.value),
            ['102', '103'],
        );

        // Solved filter keeps only OK (A)
        const solved = SatoriSubmit.filterProblemOptions(
            options,
            '',
            'solved',
            statuses,
            SatoriCommon.normalizeSearchText,
        );
        assert.deepEqual(
            solved.map((o) => o.value),
            ['101'],
        );

        // View switcher labels and hidden CSS rules
        assert.deepEqual(SatoriSubmit.getProblemChooserToggleMeta('custom'), {
            mode: 'custom',
            isCustom: true,
            buttonLabel: 'Native view',
            title: 'Switch to browser-native problem view',
        });
        assert.deepEqual(SatoriSubmit.getProblemChooserToggleMeta('native'), {
            mode: 'native',
            isCustom: false,
            buttonLabel: 'Custom view',
            title: 'Switch to searchable custom problem view',
        });

        const fs = require('node:fs');
        const submitCss = fs.readFileSync(
            path.join(ROOT, 'css/submit.css'),
            'utf8',
        );
        assert.match(
            submitCss,
            /\.se-problem-trigger\[hidden\][\s\S]*display:\s*none\s*!important/,
        );
        assert.match(
            submitCss,
            /\.se-native-select-hidden[\s\S]*display:\s*none\s*!important/,
        );
        for (const htmlFile of ['popup.html', 'options.html']) {
            const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
            assert.ok(html.includes('Custom view (searchable)'), htmlFile);
            assert.ok(html.includes('Native view (browser default)'), htmlFile);
        }
    });
});
