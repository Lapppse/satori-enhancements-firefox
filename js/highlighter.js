(function (root) {
    'use strict';

    if (root.SatoriHighlighter) {
        return;
    }

    const CPP_KEYWORDS = new Set([
        'alignas',
        'alignof',
        'and',
        'and_eq',
        'asm',
        'auto',
        'bitand',
        'bitor',
        'break',
        'case',
        'catch',
        'class',
        'co_await',
        'co_return',
        'co_yield',
        'compl',
        'concept',
        'const',
        'consteval',
        'constexpr',
        'constinit',
        'const_cast',
        'continue',
        'decltype',
        'default',
        'delete',
        'do',
        'dynamic_cast',
        'else',
        'enum',
        'explicit',
        'export',
        'extern',
        'final',
        'for',
        'friend',
        'goto',
        'if',
        'inline',
        'mutable',
        'namespace',
        'new',
        'noexcept',
        'not',
        'not_eq',
        'operator',
        'or',
        'or_eq',
        'override',
        'private',
        'protected',
        'public',
        'register',
        'reinterpret_cast',
        'requires',
        'return',
        'sizeof',
        'static',
        'static_assert',
        'static_cast',
        'struct',
        'switch',
        'template',
        'this',
        'thread_local',
        'throw',
        'try',
        'typedef',
        'typeid',
        'typename',
        'union',
        'using',
        'virtual',
        'volatile',
        'while',
        'xor',
        'xor_eq',
    ]);

    const CPP_TYPES = new Set([
        'bool',
        'char',
        'char8_t',
        'char16_t',
        'char32_t',
        'double',
        'float',
        'int',
        'int8_t',
        'int16_t',
        'int32_t',
        'int64_t',
        'intmax_t',
        'intptr_t',
        'long',
        'ptrdiff_t',
        'short',
        'signed',
        'size_t',
        'ssize_t',
        'uint8_t',
        'uint16_t',
        'uint32_t',
        'uint64_t',
        'uintmax_t',
        'uintptr_t',
        'unsigned',
        'void',
        'wchar_t',
    ]);

    const CPP_BUILTINS = new Set([
        'array',
        'bitset',
        'cerr',
        'cin',
        'clog',
        'cout',
        'deque',
        'endl',
        'fprintf',
        'fscanf',
        'list',
        'make_pair',
        'make_tuple',
        'map',
        'max',
        'min',
        'move',
        'multimap',
        'multiset',
        'pair',
        'printf',
        'priority_queue',
        'puts',
        'queue',
        'scanf',
        'set',
        'sort',
        'stack',
        'std',
        'string',
        'string_view',
        'swap',
        'tuple',
        'unordered_map',
        'unordered_set',
        'vector',
    ]);

    const CPP_LITERALS = new Set(['true', 'false', 'nullptr', 'NULL']);

    const PYTHON_KEYWORDS = new Set([
        'and',
        'as',
        'assert',
        'async',
        'await',
        'break',
        'case',
        'class',
        'continue',
        'def',
        'del',
        'elif',
        'else',
        'except',
        'finally',
        'for',
        'from',
        'global',
        'if',
        'import',
        'in',
        'is',
        'lambda',
        'match',
        'nonlocal',
        'not',
        'or',
        'pass',
        'raise',
        'return',
        'try',
        'while',
        'with',
        'yield',
    ]);

    const PYTHON_BUILTINS = new Set([
        'abs',
        'all',
        'any',
        'bin',
        'bool',
        'bytearray',
        'bytes',
        'chr',
        'dict',
        'divmod',
        'enumerate',
        'filter',
        'float',
        'frozenset',
        'hex',
        'input',
        'int',
        'isinstance',
        'len',
        'list',
        'map',
        'max',
        'min',
        'next',
        'oct',
        'open',
        'ord',
        'pow',
        'print',
        'range',
        'reversed',
        'round',
        'set',
        'slice',
        'sorted',
        'str',
        'sum',
        'super',
        'tuple',
        'type',
        'zip',
    ]);

    const PYTHON_LITERALS = new Set(['True', 'False', 'None']);

    const SQL_KEYWORDS = new Set([
        'all',
        'alter',
        'and',
        'as',
        'asc',
        'between',
        'by',
        'case',
        'cast',
        'check',
        'column',
        'constraint',
        'create',
        'cross',
        'default',
        'delete',
        'desc',
        'distinct',
        'drop',
        'else',
        'end',
        'except',
        'exists',
        'foreign',
        'from',
        'full',
        'group',
        'having',
        'in',
        'index',
        'inner',
        'insert',
        'intersect',
        'into',
        'is',
        'join',
        'key',
        'left',
        'like',
        'limit',
        'not',
        'offset',
        'on',
        'or',
        'order',
        'outer',
        'primary',
        'recursive',
        'references',
        'returning',
        'right',
        'select',
        'set',
        'table',
        'then',
        'union',
        'unique',
        'update',
        'using',
        'values',
        'view',
        'when',
        'where',
        'with',
    ]);

    const SQL_BUILTINS = new Set([
        'avg',
        'coalesce',
        'count',
        'dense_rank',
        'lower',
        'max',
        'min',
        'nullif',
        'rank',
        'row_number',
        'substr',
        'substring',
        'sum',
        'trim',
        'upper',
    ]);

    const SQL_LITERALS = new Set(['null', 'true', 'false']);

    const ASM_KEYWORDS = new Set([
        'adc',
        'add',
        'and',
        'bsf',
        'bsr',
        'bswap',
        'bt',
        'btc',
        'btr',
        'bts',
        'call',
        'cbw',
        'cdq',
        'cdqe',
        'clc',
        'cld',
        'cli',
        'cmova',
        'cmovae',
        'cmovb',
        'cmovbe',
        'cmove',
        'cmovg',
        'cmovge',
        'cmovl',
        'cmovle',
        'cmovne',
        'cmovz',
        'cmp',
        'cmpxchg',
        'cqo',
        'cwd',
        'cwde',
        'dec',
        'div',
        'enter',
        'hlt',
        'idiv',
        'imul',
        'inc',
        'int',
        'ja',
        'jae',
        'jb',
        'jbe',
        'jc',
        'je',
        'jg',
        'jge',
        'jl',
        'jle',
        'jmp',
        'jna',
        'jnb',
        'jnc',
        'jne',
        'jng',
        'jnl',
        'jnz',
        'js',
        'jz',
        'lea',
        'leave',
        'loop',
        'mov',
        'movabs',
        'movaps',
        'movd',
        'movq',
        'movsd',
        'movss',
        'movsx',
        'movsxd',
        'movups',
        'movzx',
        'mul',
        'neg',
        'nop',
        'not',
        'or',
        'pop',
        'popa',
        'push',
        'pusha',
        'rcl',
        'rcr',
        'rep',
        'repe',
        'repne',
        'ret',
        'rol',
        'ror',
        'sal',
        'sar',
        'sbb',
        'seta',
        'setae',
        'setb',
        'setbe',
        'sete',
        'setg',
        'setge',
        'setl',
        'setle',
        'setne',
        'setz',
        'shl',
        'shr',
        'stc',
        'std',
        'sti',
        'sub',
        'syscall',
        'test',
        'xadd',
        'xchg',
        'xor',
    ]);

    const ASM_DIRECTIVES = new Set([
        'align',
        'bits',
        'byte',
        'db',
        'dd',
        'dq',
        'dw',
        'dword',
        'equ',
        'extern',
        'global',
        'qword',
        'resb',
        'resd',
        'resq',
        'resw',
        'section',
        'segment',
        'times',
        'word',
    ]);

    const ASM_REGISTER_REGEX =
        /^(?:[er]?[abcd]x|[er]?[sd]i|[er]?[bs]p|[er]?ip|[abcd][hl]|sil|dil|bpl|spl|r(?:[89]|1[0-5])[dwb]?|[cdefgs]s|[xyz]mm(?:[0-9]|[12][0-9]|3[01])|st[0-7])$/i;

    const JAVA_KEYWORDS = new Set([
        'abstract',
        'assert',
        'break',
        'case',
        'catch',
        'class',
        'continue',
        'default',
        'do',
        'else',
        'enum',
        'extends',
        'final',
        'finally',
        'for',
        'if',
        'implements',
        'import',
        'instanceof',
        'interface',
        'native',
        'new',
        'package',
        'private',
        'protected',
        'public',
        'record',
        'return',
        'sealed',
        'static',
        'strictfp',
        'super',
        'switch',
        'synchronized',
        'this',
        'throw',
        'throws',
        'transient',
        'try',
        'var',
        'volatile',
        'while',
        'yield',
    ]);

    const JAVA_TYPES = new Set([
        'boolean',
        'byte',
        'char',
        'double',
        'float',
        'int',
        'long',
        'short',
        'void',
        'String',
        'Integer',
        'Long',
        'Double',
        'Boolean',
        'Object',
        'List',
        'ArrayList',
        'Map',
        'HashMap',
        'Set',
        'HashSet',
    ]);

    const RUST_KEYWORDS = new Set([
        'as',
        'async',
        'await',
        'break',
        'const',
        'continue',
        'crate',
        'dyn',
        'else',
        'enum',
        'extern',
        'fn',
        'for',
        'if',
        'impl',
        'in',
        'let',
        'loop',
        'match',
        'mod',
        'move',
        'mut',
        'pub',
        'ref',
        'return',
        'self',
        'Self',
        'static',
        'struct',
        'super',
        'trait',
        'type',
        'unsafe',
        'use',
        'where',
        'while',
    ]);

    const RUST_TYPES = new Set([
        'bool',
        'char',
        'f32',
        'f64',
        'i8',
        'i16',
        'i32',
        'i64',
        'i128',
        'isize',
        'str',
        'u8',
        'u16',
        'u32',
        'u64',
        'u128',
        'usize',
        'String',
        'Vec',
        'Option',
        'Result',
        'Box',
        'HashMap',
        'HashSet',
        'BTreeMap',
        'BTreeSet',
    ]);

    const PASCAL_KEYWORDS = new Set([
        'and',
        'array',
        'begin',
        'case',
        'const',
        'div',
        'do',
        'downto',
        'else',
        'end',
        'file',
        'for',
        'function',
        'goto',
        'if',
        'in',
        'label',
        'mod',
        'nil',
        'not',
        'of',
        'or',
        'packed',
        'procedure',
        'program',
        'record',
        'repeat',
        'set',
        'then',
        'to',
        'type',
        'until',
        'uses',
        'var',
        'while',
        'with',
        'xor',
    ]);

    const HASKELL_KEYWORDS = new Set([
        'case',
        'class',
        'data',
        'default',
        'deriving',
        'do',
        'else',
        'forall',
        'foreign',
        'hiding',
        'if',
        'import',
        'in',
        'infix',
        'infixl',
        'infixr',
        'instance',
        'let',
        'module',
        'newtype',
        'of',
        'qualified',
        'then',
        'type',
        'where',
    ]);

    const GO_KEYWORDS = new Set([
        'break',
        'case',
        'chan',
        'const',
        'continue',
        'default',
        'defer',
        'else',
        'fallthrough',
        'for',
        'func',
        'go',
        'goto',
        'if',
        'import',
        'interface',
        'map',
        'package',
        'range',
        'return',
        'select',
        'struct',
        'switch',
        'type',
        'var',
    ]);

    const GO_TYPES = new Set([
        'any',
        'bool',
        'byte',
        'comparable',
        'complex64',
        'complex128',
        'error',
        'float32',
        'float64',
        'int',
        'int8',
        'int16',
        'int32',
        'int64',
        'rune',
        'string',
        'uint',
        'uint8',
        'uint16',
        'uint32',
        'uint64',
        'uintptr',
    ]);

    const GO_BUILTINS = new Set([
        'append',
        'cap',
        'clear',
        'close',
        'complex',
        'copy',
        'delete',
        'imag',
        'len',
        'make',
        'max',
        'min',
        'new',
        'panic',
        'print',
        'println',
        'real',
        'recover',
    ]);

    const GO_LITERALS = new Set(['true', 'false', 'iota', 'nil']);

    const JS_KEYWORDS = new Set([
        'async',
        'await',
        'break',
        'case',
        'catch',
        'class',
        'const',
        'continue',
        'debugger',
        'default',
        'delete',
        'do',
        'else',
        'export',
        'extends',
        'finally',
        'for',
        'from',
        'function',
        'if',
        'import',
        'in',
        'instanceof',
        'let',
        'new',
        'of',
        'return',
        'static',
        'super',
        'switch',
        'this',
        'throw',
        'try',
        'typeof',
        'var',
        'void',
        'while',
        'with',
        'yield',
    ]);

    function normalizeLanguage(lang) {
        if (!lang || typeof lang !== 'string') {
            return 'cpp';
        }
        const lower = lang.toLowerCase().trim();
        if (
            [
                'c',
                'h',
                'cc',
                'cpp',
                'cxx',
                'hpp',
                'hxx',
                'c++',
                'cp',
            ].includes(lower)
        ) {
            return 'cpp';
        }
        if (['py', 'py3', 'python'].includes(lower)) {
            return 'python';
        }
        if (['asm', 'x86asm', 'nasm', 's'].includes(lower)) {
            return 'x86asm';
        }
        if (lower === 'sql') {
            return 'sql';
        }
        if (lower === 'java') {
            return 'java';
        }
        if (['rs', 'rust'].includes(lower)) {
            return 'rust';
        }
        if (['go', 'golang'].includes(lower)) {
            return 'go';
        }
        if (['pas', 'pascal', 'pp'].includes(lower)) {
            return 'pascal';
        }
        if (['hs', 'haskell'].includes(lower)) {
            return 'haskell';
        }
        if (['js', 'mjs', 'cjs', 'ts', 'javascript', 'typescript'].includes(lower)) {
            return 'js';
        }
        return 'generic';
    }

    function isIdentStart(ch) {
        return (
            (ch >= 'a' && ch <= 'z') ||
            (ch >= 'A' && ch <= 'Z') ||
            ch === '_'
        );
    }

    function isIdentPart(ch) {
        return isIdentStart(ch) || (ch >= '0' && ch <= '9');
    }

    function isDigit(ch) {
        return ch >= '0' && ch <= '9';
    }

    function isHexDigit(ch) {
        return (
            isDigit(ch) ||
            (ch >= 'a' && ch <= 'f') ||
            (ch >= 'A' && ch <= 'F')
        );
    }

    function readQuoted(code, start, quote, allowMultiline) {
        let i = start + 1;
        while (i < code.length) {
            const ch = code[i];
            if (ch === '\\') {
                i += 2;
                continue;
            }
            if (ch === quote) {
                return i + 1;
            }
            if (!allowMultiline && ch === '\n') {
                return i;
            }
            i++;
        }
        return code.length;
    }

    function readNumber(code, start, lang) {
        let i = start;
        if (
            code[i] === '0' &&
            i + 1 < code.length &&
            (code[i + 1] === 'x' || code[i + 1] === 'X')
        ) {
            i += 2;
            while (
                i < code.length &&
                (isHexDigit(code[i]) || code[i] === '_' || code[i] === "'")
            ) {
                i++;
            }
        } else if (
            code[i] === '0' &&
            i + 1 < code.length &&
            (code[i + 1] === 'b' || code[i + 1] === 'B')
        ) {
            i += 2;
            while (
                i < code.length &&
                (code[i] === '0' ||
                    code[i] === '1' ||
                    code[i] === '_' ||
                    code[i] === "'")
            ) {
                i++;
            }
        } else {
            while (
                i < code.length &&
                (isDigit(code[i]) || code[i] === '_' || code[i] === "'")
            ) {
                i++;
            }
            if (code[i] === '.' && isDigit(code[i + 1])) {
                i++;
                while (i < code.length && (isDigit(code[i]) || code[i] === '_')) {
                    i++;
                }
            }
            if (code[i] === 'e' || code[i] === 'E') {
                let expIdx = i + 1;
                if (code[expIdx] === '+' || code[expIdx] === '-') {
                    expIdx++;
                }
                if (isDigit(code[expIdx])) {
                    i = expIdx;
                    while (i < code.length && isDigit(code[i])) {
                        i++;
                    }
                }
            }
        }

        // Suffixes (e.g., ull, ll, l, u, f, h in asm)
        if (lang === 'x86asm' && (code[i] === 'h' || code[i] === 'H')) {
            i++;
        } else {
            while (
                i < code.length &&
                ((code[i] >= 'a' && code[i] <= 'z') ||
                    (code[i] >= 'A' && code[i] <= 'Z'))
            ) {
                i++;
            }
        }
        return i;
    }

    function classifyWord(word, lang) {
        switch (lang) {
            case 'cpp':
                if (CPP_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (CPP_TYPES.has(word)) {
                    return 'type';
                }
                if (CPP_BUILTINS.has(word)) {
                    return 'built_in';
                }
                if (CPP_LITERALS.has(word)) {
                    return 'literal';
                }
                return null;
            case 'python':
                if (PYTHON_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (PYTHON_LITERALS.has(word)) {
                    return 'literal';
                }
                if (PYTHON_BUILTINS.has(word)) {
                    return 'built_in';
                }
                return null;
            case 'sql': {
                const low = word.toLowerCase();
                if (SQL_KEYWORDS.has(low)) {
                    return 'keyword';
                }
                if (SQL_LITERALS.has(low)) {
                    return 'literal';
                }
                if (SQL_BUILTINS.has(low)) {
                    return 'built_in';
                }
                return null;
            }
            case 'x86asm': {
                const low = word.toLowerCase();
                if (ASM_KEYWORDS.has(low)) {
                    return 'keyword';
                }
                if (ASM_DIRECTIVES.has(low)) {
                    return 'meta';
                }
                if (ASM_REGISTER_REGEX.test(word)) {
                    return 'built_in';
                }
                return null;
            }
            case 'java':
                if (JAVA_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (JAVA_TYPES.has(word)) {
                    return 'type';
                }
                if (word === 'true' || word === 'false' || word === 'null') {
                    return 'literal';
                }
                return null;
            case 'rust':
                if (RUST_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (RUST_TYPES.has(word)) {
                    return 'type';
                }
                if (word === 'true' || word === 'false') {
                    return 'literal';
                }
                return null;
            case 'go':
                if (GO_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (GO_TYPES.has(word)) {
                    return 'type';
                }
                if (GO_BUILTINS.has(word)) {
                    return 'built_in';
                }
                if (GO_LITERALS.has(word)) {
                    return 'literal';
                }
                return null;
            case 'pascal': {
                const low = word.toLowerCase();
                if (PASCAL_KEYWORDS.has(low)) {
                    return 'keyword';
                }
                if (low === 'true' || low === 'false') {
                    return 'literal';
                }
                return null;
            }
            case 'haskell':
                if (HASKELL_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (word === 'True' || word === 'False') {
                    return 'literal';
                }
                return null;
            case 'js':
                if (JS_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (
                    word === 'true' ||
                    word === 'false' ||
                    word === 'null' ||
                    word === 'undefined'
                ) {
                    return 'literal';
                }
                return null;
            default:
                if (CPP_KEYWORDS.has(word) || PYTHON_KEYWORDS.has(word)) {
                    return 'keyword';
                }
                if (
                    word === 'true' ||
                    word === 'false' ||
                    word === 'null' ||
                    word === 'None'
                ) {
                    return 'literal';
                }
                return null;
        }
    }

    const MAX_HIGHLIGHT_CHARS = 256 * 1024;
    const MAX_INLINE_HIGHLIGHT_CHARS = 128 * 1024;

    /**
     * Tokenize source code into [{ type: string|null, value: string }].
     * @param {string} code
     * @param {string|null|undefined} language
     * @returns {Array<{ type: string|null, value: string }>}
     */
    function tokenize(code, language) {
        const lang = normalizeLanguage(language);
        const tokens = [];
        const len = code.length;
        let i = 0;
        let lineHasNonWs = false;

        const push = (type, value) => {
            if (value === '') {
                return;
            }
            const lastNl = value.lastIndexOf('\n');
            if (lastNl !== -1) {
                lineHasNonWs = false;
                for (let k = lastNl + 1; k < value.length; k++) {
                    const c = value[k];
                    if (c !== ' ' && c !== '\t' && c !== '\r') {
                        lineHasNonWs = true;
                        break;
                    }
                }
            } else if (!lineHasNonWs) {
                for (let k = 0; k < value.length; k++) {
                    const c = value[k];
                    if (c !== ' ' && c !== '\t' && c !== '\r') {
                        lineHasNonWs = true;
                        break;
                    }
                }
            }
            const last = tokens[tokens.length - 1];
            if (last && last.type === type) {
                last.value += value;
            } else {
                tokens.push({ type, value });
            }
        };

        while (i < len) {
            const ch = code[i];
            const next = code[i + 1];

            // Line comments
            if (
                (lang === 'cpp' ||
                    lang === 'java' ||
                    lang === 'rust' ||
                    lang === 'go' ||
                    lang === 'js' ||
                    lang === 'pascal' ||
                    lang === 'generic') &&
                ch === '/' &&
                next === '/'
            ) {
                let end = code.indexOf('\n', i);
                if (end === -1) {
                    end = len;
                }
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            if (
                (lang === 'sql' || lang === 'haskell') &&
                ch === '-' &&
                next === '-'
            ) {
                let end = code.indexOf('\n', i);
                if (end === -1) {
                    end = len;
                }
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            if (lang === 'python' && ch === '#') {
                let end = code.indexOf('\n', i);
                if (end === -1) {
                    end = len;
                }
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            if (lang === 'x86asm' && (ch === ';' || ch === '#')) {
                let end = code.indexOf('\n', i);
                if (end === -1) {
                    end = len;
                }
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            // Block comments /* ... */
            if (
                lang !== 'python' &&
                lang !== 'x86asm' &&
                ch === '/' &&
                next === '*'
            ) {
                let end = code.indexOf('*/', i + 2);
                end = end === -1 ? len : end + 2;
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            // Haskell block comments {- ... -}
            if (lang === 'haskell' && ch === '{' && next === '-') {
                let end = code.indexOf('-}', i + 2);
                end = end === -1 ? len : end + 2;
                push('comment', code.slice(i, end));
                i = end;
                continue;
            }

            // C/C++ preprocessor directives at start of line (O(1) state check)
            if (lang === 'cpp' && ch === '#' && !lineHasNonWs) {
                let end = code.indexOf('\n', i);
                if (end === -1) {
                    end = len;
                }
                const line = code.slice(i, end);
                const incMatch = /^(\s*#\s*include\s*)(<[^>]+>|"[^"]+")/.exec(
                    line,
                );
                if (incMatch) {
                    push('meta', incMatch[1]);
                    push('meta-string', incMatch[2]);
                    push('meta', line.slice(incMatch[0].length));
                } else {
                    push('meta', line);
                }
                i = end;
                continue;
            }

            // Python triple-quoted strings
            if (
                lang === 'python' &&
                (ch === '"' || ch === "'") &&
                code[i + 1] === ch &&
                code[i + 2] === ch
            ) {
                const delim = ch + ch + ch;
                let end = code.indexOf(delim, i + 3);
                end = end === -1 ? len : end + 3;
                push('string', code.slice(i, end));
                i = end;
                continue;
            }

            // Quoted strings / chars (including backtick strings in JS and Go)
            if (
                ch === '"' ||
                ch === "'" ||
                ((lang === 'js' || lang === 'go') && ch === '`')
            ) {
                const end = readQuoted(code, i, ch, ch === '`');
                push('string', code.slice(i, end));
                i = end;
                continue;
            }

            // Python decorators / Java annotations
            if ((lang === 'python' || lang === 'java') && ch === '@') {
                let end = i + 1;
                while (end < len && (isIdentPart(code[end]) || code[end] === '.')) {
                    end++;
                }
                push('meta', code.slice(i, end));
                i = end;
                continue;
            }

            // ASM directives starting with dot (.text, .globl, etc.)
            if (lang === 'x86asm' && ch === '.' && isIdentStart(next || '')) {
                let end = i + 1;
                while (end < len && isIdentPart(code[end])) {
                    end++;
                }
                push('meta', code.slice(i, end));
                i = end;
                continue;
            }

            // Numbers
            if (
                isDigit(ch) ||
                (ch === '.' && i + 1 < len && isDigit(code[i + 1]))
            ) {
                const end = readNumber(code, i, lang);
                push('number', code.slice(i, end));
                i = end;
                continue;
            }

            // Identifiers & keywords
            if (isIdentStart(ch)) {
                let end = i + 1;
                while (end < len && isIdentPart(code[end])) {
                    end++;
                }
                const word = code.slice(i, end);
                if (lang === 'x86asm' && code[end] === ':') {
                    push('symbol', word + ':');
                    i = end + 1;
                    continue;
                }
                const cls = classifyWord(word, lang);
                push(cls, word);
                i = end;
                continue;
            }

            push(null, ch);
            i++;
        }

        return tokens;
    }

    /**
     * Split a flat token stream into per-line token arrays so multi-line
     * tokens (comments, template strings) stay cleanly contained per row.
     * @param {Array<{ type: string|null, value: string }>} tokens
     * @returns {Array<Array<{ type: string|null, value: string }>>}
     */
    function splitTokensByLine(tokens) {
        const lines = [[]];
        for (const token of tokens) {
            const parts = token.value.split('\n');
            for (let p = 0; p < parts.length; p++) {
                if (p > 0) {
                    lines.push([]);
                }
                if (parts[p] !== '') {
                    lines[lines.length - 1].push({
                        type: token.type,
                        value: parts[p],
                    });
                }
            }
        }
        // Drop a trailing empty line caused by a final newline
        if (lines.length > 1 && lines[lines.length - 1].length === 0) {
            lines.pop();
        }
        return lines;
    }

    /**
     * Detect language hint from element class names (e.g., `lang-cpp`).
     * @param {Element} element
     * @returns {string|null}
     */
    function detectLanguageFromElement(element) {
        if (!element || !element.classList) {
            return null;
        }
        for (const cls of element.classList) {
            if (cls.startsWith('lang-')) {
                return cls.slice(5);
            }
            if (cls.startsWith('language-')) {
                return cls.slice(9);
            }
        }
        return null;
    }

    /**
     * Highlight a `<pre>` / `<code>` block in place using safe DOM APIs
     * (zero `innerHTML`) and add line numbers.
     * @param {Element} block
     * @param {string|null} [language]
     */
    function highlightElement(block, language) {
        if (!block) {
            return;
        }
        const rawCode = block.textContent || '';
        if (rawCode.length > MAX_HIGHLIGHT_CHARS) {
            if (block.classList && typeof block.classList.remove === 'function') {
                block.classList.remove('hljs');
            }
            block.textContent = rawCode;
            return;
        }
        const doc =
            block.ownerDocument ||
            (typeof document !== 'undefined' ? document : null);
        if (!doc) {
            return;
        }
        const lang = language || detectLanguageFromElement(block) || 'cpp';
        const tokens = tokenize(rawCode, lang);
        const lines = splitTokensByLine(tokens);

        const table = doc.createElement('table');
        table.className = 'hljs-ln';
        const tbody = doc.createElement('tbody');

        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
            const tr = doc.createElement('tr');

            const numTd = doc.createElement('td');
            numTd.className = 'hljs-ln-numbers';
            numTd.setAttribute('data-line-number', String(lineIdx + 1));
            numTd.textContent = String(lineIdx + 1);

            const codeTd = doc.createElement('td');
            codeTd.className = 'hljs-ln-code';
            const lineTokens = lines[lineIdx];
            if (lineTokens.length === 0) {
                codeTd.appendChild(doc.createTextNode('\n'));
            } else {
                for (const token of lineTokens) {
                    if (token.type) {
                        const span = doc.createElement('span');
                        span.className = `hljs-${token.type}`;
                        span.textContent = token.value;
                        codeTd.appendChild(span);
                    } else {
                        codeTd.appendChild(doc.createTextNode(token.value));
                    }
                }
            }

            tr.appendChild(numTd);
            tr.appendChild(codeTd);
            tbody.appendChild(tr);
        }

        table.appendChild(tbody);
        block.classList.add('hljs');
        block.replaceChildren(table);
    }

    /**
     * Render tokenized code directly into an element as inline Text nodes and
     * `<span class="hljs-*">` elements (zero `innerHTML`, no line-number table)
     * so metrics match a synchronized `<textarea>` overlay 1:1.
     * Falls back to plain text above `maxChars`.
     * @param {Element} targetEl
     * @param {string} code
     * @param {string|null|undefined} [language]
     * @param {{ maxChars?: number, padTrailingNewline?: boolean }} [options]
     * @returns {{ highlighted: boolean, truncated: boolean }}
     */
    function renderTokensToElement(targetEl, code, language, options = {}) {
        if (!targetEl) {
            return { highlighted: false, truncated: false };
        }
        const source = String(code ?? '');
        const maxChars =
            typeof options.maxChars === 'number' && options.maxChars > 0
                ? options.maxChars
                : MAX_INLINE_HIGHLIGHT_CHARS;
        const padTrailingNewline = options.padTrailingNewline !== false;

        if (source.length > maxChars) {
            targetEl.textContent =
                padTrailingNewline && source.endsWith('\n')
                    ? source + '\n'
                    : source;
            return { highlighted: false, truncated: true };
        }

        const doc =
            targetEl.ownerDocument ||
            (typeof document !== 'undefined' ? document : null);
        if (
            !doc ||
            typeof doc.createDocumentFragment !== 'function' ||
            typeof doc.createElement !== 'function' ||
            typeof doc.createTextNode !== 'function'
        ) {
            targetEl.textContent =
                padTrailingNewline && source.endsWith('\n')
                    ? source + '\n'
                    : source;
            return { highlighted: false, truncated: false };
        }

        const tokens = tokenize(source, language || 'cpp');
        const fragment = doc.createDocumentFragment();
        for (const token of tokens) {
            if (token.type) {
                const span = doc.createElement('span');
                span.className = `hljs-${token.type}`;
                span.textContent = token.value;
                fragment.appendChild(span);
            } else {
                fragment.appendChild(doc.createTextNode(token.value));
            }
        }
        if (padTrailingNewline && source.endsWith('\n')) {
            fragment.appendChild(doc.createTextNode('\n'));
        }
        targetEl.replaceChildren(fragment);
        return { highlighted: true, truncated: false };
    }

    const api = Object.freeze({
        MAX_HIGHLIGHT_CHARS,
        MAX_INLINE_HIGHLIGHT_CHARS,
        normalizeLanguage,
        tokenize,
        splitTokensByLine,
        highlightElement,
        renderTokensToElement,
    });

    root.SatoriHighlighter = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
