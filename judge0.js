// NebulaX v3.0 — Multi-Engine Code Execution (Judge0 CE + Piston EMKC + Wandbox) & 50+ Languages
(function () {
  const J0_BASE = 'https://ce.judge0.com';
  const PISTON_BASE = 'https://emkc.org/api/v2/piston';
  const WANDBOX_URL = 'https://wandbox.org/api/compile.json';

  let pistonRuntimesCache = null;

  const LANGS = {
    // Web & Docs
    html:       { label: 'Web (HTML / CSS / JS)', monaco: 'html', exts: ['html', 'htm'], snippet: null },
    md:         { label: 'Markdown Preview', monaco: 'markdown', exts: ['md'], snippet: '# Markdown Preview\n\nWrite **Markdown** and click Run!' },

    // Popular
    python:     { label: 'Python 3', monaco: 'python', exts: ['py', 'ipynb'], j0: 71, piston: ['python', 'python3'], wandbox: 'cpython-head', snippet: 'print("Python 3 Ready in NebulaX v3.0")' },
    python2:    { label: 'Python 2.7', monaco: 'python', exts: ['py2'], j0: 70, piston: ['python2'], snippet: 'print "Python 2 Ready"' },
    pypy:       { label: 'PyPy 3', monaco: 'python', exts: ['pypy'], piston: ['pypy'], wandbox: 'pypy-head', snippet: 'print("PyPy 3 Ready")' },
    javascript: { label: 'JavaScript (Node.js)', monaco: 'javascript', exts: ['js', 'mjs', 'cjs', 'jsx'], j0: 63, piston: ['javascript', 'node'], wandbox: 'nodejs-head', snippet: 'console.log("Node.js Ready in NebulaX v3.0");' },
    deno:       { label: 'Deno (TS / JS)', monaco: 'typescript', exts: ['deno.ts'], piston: ['deno'], snippet: 'console.log("Deno Ready");' },
    bun:        { label: 'Bun (JS / TS)', monaco: 'typescript', exts: ['bun.ts'], piston: ['bun'], snippet: 'console.log("Bun Ready");' },
    typescript: { label: 'TypeScript', monaco: 'typescript', exts: ['ts', 'tsx'], j0: 74, piston: ['typescript'], wandbox: 'typescript-head', snippet: 'const msg: string = "TypeScript Ready";\nconsole.log(msg);' },
    cpp:        { label: 'C++ (GCC)', monaco: 'cpp', exts: ['cpp', 'cc', 'cxx', 'hpp'], j0: 54, piston: ['c++', 'cpp'], wandbox: 'gcc-head', snippet: '#include <iostream>\nint main() {\n    std::cout << "C++ Ready in NebulaX v3.0" << std::endl;\n    return 0;\n}' },
    cpp_clang:  { label: 'C++ (Clang)', monaco: 'cpp', exts: ['cxx'], j0: 76, wandbox: 'clang-head', snippet: '#include <iostream>\nint main() {\n    std::cout << "Clang C++ Ready" << std::endl;\n    return 0;\n}' },
    java:       { label: 'Java', monaco: 'java', exts: ['java'], j0: 62, piston: ['java'], wandbox: 'openjdk-head', snippet: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Java Ready in NebulaX v3.0");\n    }\n}' },
    rust:       { label: 'Rust', monaco: 'rust', exts: ['rs'], j0: 73, piston: ['rust'], wandbox: 'rust-head', snippet: 'fn main() {\n    println!("Rust Ready in NebulaX v3.0");\n}' },
    go:         { label: 'Go', monaco: 'go', exts: ['go'], j0: 60, piston: ['go'], wandbox: 'go-head', snippet: 'package main\nimport "fmt"\nfunc main() {\n    fmt.Println("Go Ready in NebulaX v3.0")\n}' },
    csharp:     { label: 'C# (Mono / .NET)', monaco: 'csharp', exts: ['cs'], j0: 51, piston: ['csharp', 'csharp.net'], wandbox: 'mono-head', snippet: 'using System;\nclass Program {\n    static void Main() => Console.WriteLine("C# Ready");\n}' },

    // Mobile & Modern
    kotlin:     { label: 'Kotlin', monaco: 'kotlin', exts: ['kt', 'kts'], j0: 78, piston: ['kotlin'], snippet: 'fun main() {\n    println("Kotlin Ready")\n}' },
    swift:      { label: 'Swift', monaco: 'swift', exts: ['swift'], j0: 83, piston: ['swift'], wandbox: 'swift-head', snippet: 'print("Swift Ready")' },
    dart:       { label: 'Dart', monaco: 'dart', exts: ['dart'], piston: ['dart'], snippet: 'void main() {\n  print("Dart Ready");\n}' },
    zig:        { label: 'Zig', monaco: 'rust', exts: ['zig'], piston: ['zig'], wandbox: 'zig-head', snippet: 'const std = @import("std");\npub fn main() !void {\n    std.debug.print("Zig Ready\\n", .{});\n}' },
    vlang:      { label: 'V (Vlang)', monaco: 'go', exts: ['v'], piston: ['vlang', 'v'], snippet: 'fn main() {\n    println("Vlang Ready")\n}' },
    odin:       { label: 'Odin', monaco: 'rust', exts: ['odin'], piston: ['odin'], snippet: 'package main\nimport "core:fmt"\nmain :: proc() {\n    fmt.println("Odin Ready")\n}' },
    nim:        { label: 'Nim', monaco: 'python', exts: ['nim'], piston: ['nim'], wandbox: 'nim-head', snippet: 'echo "Nim Ready"' },
    crystal:    { label: 'Crystal', monaco: 'ruby', exts: ['cr'], piston: ['crystal'], wandbox: 'crystal-head', snippet: 'puts "Crystal Ready"' },
    julia:      { label: 'Julia', monaco: 'julia', exts: ['jl'], piston: ['julia'], snippet: 'println("Julia Ready")' },
    elixir:     { label: 'Elixir', monaco: 'elixir', exts: ['ex', 'exs'], j0: 57, piston: ['elixir'], snippet: 'IO.puts("Elixir Ready")' },
    erlang:     { label: 'Erlang', monaco: 'plaintext', exts: ['erl'], j0: 58, piston: ['erlang'], snippet: '-module(main).\n-export([start/0]).\nstart() -> io:fwrite("Erlang Ready\\n").' },
    gleam:      { label: 'Gleam', monaco: 'rust', exts: ['gleam'], piston: ['gleam'], snippet: 'import gleam/io\npub fn main() {\n  io.println("Gleam Ready")\n}' },
    pony:       { label: 'Pony', monaco: 'python', exts: ['pony'], piston: ['pony', 'ponyc'], wandbox: 'pony-head', snippet: 'actor Main\n  new create(env: Env) =>\n    env.out.print("Pony Ready")' },
    haxe:       { label: 'Haxe', monaco: 'typescript', exts: ['hx'], piston: ['haxe'], snippet: 'class Main {\n  static function main() {\n    trace("Haxe Ready");\n  }\n}' },
    vala:       { label: 'Vala', monaco: 'csharp', exts: ['vala'], piston: ['vala'], snippet: 'void main() {\n    print("Vala Ready\\n");\n}' },
    coffeescript:{ label: 'CoffeeScript', monaco: 'coffeescript', exts: ['coffee'], piston: ['coffeescript'], snippet: 'console.log "CoffeeScript Ready"' },
    elm:        { label: 'Elm', monaco: 'plaintext', exts: ['elm'], piston: ['elm'], snippet: 'module Main exposing (main)\nimport Html exposing (text)\nmain = text "Elm Ready"' },

    // Systems & Classic
    c:          { label: 'C (GCC)', monaco: 'c', exts: ['c', 'h'], j0: 50, piston: ['c'], wandbox: 'gcc-head-c', snippet: '#include <stdio.h>\nint main() {\n    printf("C Ready in NebulaX v3.0\\n");\n    return 0;\n}' },
    c_clang:    { label: 'C (Clang)', monaco: 'c', exts: ['c'], j0: 75, wandbox: 'clang-head-c', snippet: '#include <stdio.h>\nint main() {\n    printf("Clang C Ready\\n");\n    return 0;\n}' },
    asm:        { label: 'Assembly (NASM)', monaco: 'plaintext', exts: ['asm', 's'], j0: 45, piston: ['nasm', 'nasm64'], snippet: 'section .data\n    msg db "ASM Ready", 10\nsection .text\n    global _start\n_start:\n    mov eax, 4\n    mov ebx, 1\n    mov ecx, msg\n    mov edx, 10\n    int 0x80\n    mov eax, 1\n    xor ebx, ebx\n    int 0x80' },
    fortran:    { label: 'Fortran', monaco: 'plaintext', exts: ['f90', 'f95', 'f'], j0: 59, piston: ['fortran'], snippet: 'program hello\n  print *, "Fortran Ready"\nend program hello' },
    cobol:      { label: 'COBOL', monaco: 'plaintext', exts: ['cob', 'cbl'], j0: 77, piston: ['cobol'], snippet: '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       PROCEDURE DIVISION.\n           DISPLAY "COBOL READY".\n           STOP RUN.' },
    pascal:     { label: 'Pascal (FPC)', monaco: 'pascal', exts: ['pas'], j0: 67, piston: ['pascal'], wandbox: 'fpc-head', snippet: 'program Hello;\nbegin\n  writeln(\'Pascal Ready\');\nend.' },
    ada:        { label: 'Ada (GNAT)', monaco: 'plaintext', exts: ['adb', 'ads'], piston: ['ada'], snippet: 'with Ada.Text_IO; use Ada.Text_IO;\nprocedure Main is\nbegin\n   Put_Line("Ada Ready");\nend Main;' },
    d:          { label: 'D (DMD)', monaco: 'cpp', exts: ['d'], j0: 56, piston: ['d'], wandbox: 'dmd-head', snippet: 'import std.stdio;\nvoid main() { writeln("D Ready"); }' },
    objc:       { label: 'Objective-C', monaco: 'objective-c', exts: ['m'], j0: 79, snippet: '#import <Foundation/Foundation.h>\nint main() { @autoreleasepool { NSLog(@"Objective-C Ready"); } return 0; }' },
    vb:         { label: 'Visual Basic (.NET)', monaco: 'vb', exts: ['vb'], j0: 84, piston: ['basic.net', 'vb'], snippet: 'Module Program\n    Sub Main()\n        Console.WriteLine("VB.NET Ready")\n    End Sub\nEnd Module' },
    basic:      { label: 'FreeBASIC', monaco: 'vb', exts: ['bas'], j0: 47, piston: ['basic'], snippet: 'PRINT "BASIC READY"\nEND' },
    forth:      { label: 'Forth', monaco: 'plaintext', exts: ['fs', 'fth'], piston: ['forth'], snippet: '." Forth Ready" CR' },
    smalltalk:  { label: 'Smalltalk', monaco: 'plaintext', exts: ['st'], piston: ['smalltalk'], snippet: 'Transcript show: \'Smalltalk Ready\'; cr.' },
    chapel:     { label: 'Chapel', monaco: 'plaintext', exts: ['chpl'], piston: ['chapel'], snippet: 'writeln("Chapel Ready");' },

    // Scripting & Shell
    bash:       { label: 'Bash', monaco: 'shell', exts: ['sh'], j0: 46, piston: ['bash'], wandbox: 'bash', snippet: 'echo "Bash Ready in NebulaX v3.0"' },
    zsh:        { label: 'Zsh', monaco: 'shell', exts: ['zsh'], piston: ['zsh'], snippet: 'echo "Zsh Ready"' },
    fish:       { label: 'Fish Shell', monaco: 'shell', exts: ['fish'], piston: ['fish'], snippet: 'echo "Fish Ready"' },
    powershell: { label: 'PowerShell', monaco: 'powershell', exts: ['ps1'], piston: ['powershell'], snippet: 'Write-Output "PowerShell Ready"' },
    php:        { label: 'PHP', monaco: 'php', exts: ['php'], j0: 68, piston: ['php'], wandbox: 'php-head', snippet: '<?php\necho "PHP Ready\\n";' },
    ruby:       { label: 'Ruby', monaco: 'ruby', exts: ['rb'], j0: 72, piston: ['ruby'], wandbox: 'ruby-head', snippet: 'puts "Ruby Ready"' },
    perl:       { label: 'Perl', monaco: 'perl', exts: ['pl'], j0: 85, piston: ['perl'], wandbox: 'perl-head', snippet: 'print "Perl Ready\\n";' },
    raku:       { label: 'Raku (Perl 6)', monaco: 'perl', exts: ['raku', 'p6'], piston: ['raku'], snippet: 'say "Raku Ready";' },
    lua:        { label: 'Lua', monaco: 'lua', exts: ['lua'], j0: 64, piston: ['lua'], wandbox: 'lua-5.4.4', snippet: 'print("Lua Ready")' },
    groovy:     { label: 'Groovy', monaco: 'java', exts: ['groovy'], j0: 88, piston: ['groovy'], snippet: 'println "Groovy Ready"' },
    tcl:        { label: 'Tcl', monaco: 'tcl', exts: ['tcl'], piston: ['tcl'], snippet: 'puts "Tcl Ready"' },
    awk:        { label: 'AWK', monaco: 'plaintext', exts: ['awk'], piston: ['awk'], snippet: 'BEGIN { print "AWK Ready" }' },
    wren:       { label: 'Wren', monaco: 'javascript', exts: ['wren'], piston: ['wren'], snippet: 'System.print("Wren Ready")' },
    io:         { label: 'Io', monaco: 'plaintext', exts: ['io'], piston: ['io'], snippet: '"Io Ready" println' },
    vim:        { label: 'Vimscript', monaco: 'plaintext', exts: ['vim'], piston: ['vim', 'vimscript'], snippet: 'echo "Vimscript Ready"' },

    // Functional & JVM
    haskell:    { label: 'Haskell (GHC)', monaco: 'plaintext', exts: ['hs'], j0: 61, piston: ['haskell'], wandbox: 'ghc-head', snippet: 'main :: IO ()\nmain = putStrLn "Haskell Ready"' },
    scala:      { label: 'Scala', monaco: 'scala', exts: ['scala'], j0: 81, piston: ['scala'], wandbox: 'scala-head', snippet: 'object Main extends App {\n  println("Scala Ready")\n}' },
    clojure:    { label: 'Clojure', monaco: 'clojure', exts: ['clj'], j0: 86, piston: ['clojure'], snippet: '(println "Clojure Ready")' },
    ocaml:      { label: 'OCaml', monaco: 'plaintext', exts: ['ml'], j0: 65, piston: ['ocaml'], snippet: 'print_endline "OCaml Ready";;' },
    fsharp:     { label: 'F#', monaco: 'fsharp', exts: ['fs', 'fsx'], j0: 87, piston: ['fsharp.net', 'fsharp'], snippet: 'printfn "F# Ready"' },
    lisp:       { label: 'Common Lisp', monaco: 'scheme', exts: ['lisp', 'cl'], j0: 55, piston: ['lisp'], snippet: '(format t "Common Lisp Ready~%")' },
    elisp:      { label: 'Emacs Lisp', monaco: 'scheme', exts: ['el'], piston: ['emacs', 'elisp'], snippet: '(princ "Emacs Lisp Ready\n")' },
    hy:         { label: 'Hy (Lisp on Python)', monaco: 'scheme', exts: ['hy'], piston: ['hy'], snippet: '(print "Hy Ready")' },
    racket:     { label: 'Racket', monaco: 'scheme', exts: ['rkt'], piston: ['racket'], snippet: '#lang racket\n(displayln "Racket Ready")' },
    scheme:     { label: 'Scheme', monaco: 'scheme', exts: ['scm'], piston: ['scheme'], snippet: '(display "Scheme Ready")\n(newline)' },
    idris:      { label: 'Idris', monaco: 'plaintext', exts: ['idr'], piston: ['idris'], snippet: 'module Main\nmain : IO ()\nmain = putStrLn "Idris Ready"' },
    clean:      { label: 'Clean', monaco: 'plaintext', exts: ['icl'], piston: ['clean'], snippet: 'module main\nStart = "Clean Ready"' },
    mercury:    { label: 'Mercury', monaco: 'plaintext', exts: ['m'], piston: ['mercury'], snippet: ':- module main.\n:- interface.\n:- import_module io.\n:- pred main(io::di, io::uo) is det.\n:- implementation.\nmain(!IO) :- io.write_string("Mercury Ready\\n", !IO).' },

    // Data, Math & DB
    r:          { label: 'R', monaco: 'r', exts: ['r'], j0: 80, piston: ['rscript', 'r'], wandbox: 'r-head', snippet: 'cat("R Ready\\n")' },
    sql:        { label: 'SQLite 3', monaco: 'sql', exts: ['sql'], j0: 82, piston: ['sqlite3'], wandbox: 'sqlite-head', snippet: 'SELECT "SQLite 3 Ready" AS status;' },
    octave:     { label: 'Octave / MATLAB', monaco: 'plaintext', exts: ['mat'], j0: 66, piston: ['octave'], snippet: 'disp("Octave Ready")' },
    maxima:     { label: 'Maxima (CAS)', monaco: 'plaintext', exts: ['mac'], piston: ['maxima'], snippet: 'print("Maxima Ready")$' },
    bc:         { label: 'bc (Arbitrary Precision)', monaco: 'plaintext', exts: ['bc'], piston: ['bc'], snippet: 'print "bc Ready\\n"\n2^100' },
    prolog:     { label: 'Prolog', monaco: 'plaintext', exts: ['pro'], j0: 69, piston: ['prolog'], snippet: ':- initialization(main).\nmain :- write(\'Prolog Ready\'), nl, halt.' },
    picat:      { label: 'Picat', monaco: 'plaintext', exts: ['pi'], piston: ['picat'], snippet: 'main => println("Picat Ready").' },

    // Esoteric & Fun
    brainfuck:  { label: 'Brainfuck', monaco: 'plaintext', exts: ['bf'], piston: ['brainfuck'], snippet: '++++++++[>++++[>++>+++>+++>+<<<<-]>+>+>->>+[<]<-]>>.>---.+++++++..+++.>>.<-.<.+++.------.--------.>>+.>++.' },
    lolcode:    { label: 'LOLCODE', monaco: 'plaintext', exts: ['lol'], piston: ['lolcode'], snippet: 'HAI 1.2\nVISIBLE "LOLCODE READY!"\nKTHXBYE' },
    befunge93:  { label: 'Befunge-93', monaco: 'plaintext', exts: ['b93'], piston: ['befunge93'], snippet: '"!ydaeR egnufeB">:#,_@' },
    cow:        { label: 'COW', monaco: 'plaintext', exts: ['cow'], piston: ['cow'], snippet: 'MoO MoO MoO MoO MoO MoO MoO MoO MoO MoO' },
    rockstar:   { label: 'Rockstar', monaco: 'plaintext', exts: ['rock'], piston: ['rockstar'], snippet: 'Shout "Rockstar Ready"' },
    golfscript: { label: 'GolfScript', monaco: 'plaintext', exts: ['gs'], piston: ['golfscript'], snippet: '"GolfScript Ready"' },
    whitespace: { label: 'Whitespace', monaco: 'plaintext', exts: ['ws'], piston: ['whitespace'], snippet: '   \t\n\t\n  ' },
    emojicode:  { label: 'Emojicode', monaco: 'plaintext', exts: ['emojic'], piston: ['emojicode'], snippet: '🏁 🍇\n  😀 🔤Emojicode Ready!🔤❗️\n🍉' }
  };

  // Resolve numeric Judge0 IDs or string keys to canonical lang key
  function resolveLangKey(keyOrId) {
    const s = String(keyOrId || 'html');
    if (LANGS[s]) return s;
    const num = parseInt(s, 10);
    if (!Number.isNaN(num)) {
      const found = Object.entries(LANGS).find(([, v]) => v.j0 === num);
      if (found) return found[0];
    }
    return s;
  }

  function encodeBase64Utf8(str) {
    return btoa(unescape(encodeURIComponent(str || '')));
  }

  function decodeBase64Utf8(b64) {
    if (!b64) return '';
    try {
      return decodeURIComponent(escape(atob(b64)));
    } catch {
      try { return atob(b64); } catch { return ''; }
    }
  }

  async function runOnJudge0(code, languageIdOrKey, stdin = '') {
    const key = resolveLangKey(languageIdOrKey);
    const j0Id = LANGS[key]?.j0 || (typeof languageIdOrKey === 'number' ? languageIdOrKey : parseInt(languageIdOrKey, 10));
    if (!j0Id || Number.isNaN(j0Id)) {
      throw new Error(`Judge0 CE does not support "${key}"`);
    }

    const payload = {
      source_code: encodeBase64Utf8(code),
      language_id: j0Id,
      stdin: encodeBase64Utf8(stdin)
    };

    const submitResp = await fetch(`${J0_BASE}/submissions/?base64_encoded=true&wait=false`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!submitResp.ok) throw new Error('Judge0 failed: HTTP ' + submitResp.status);
    const { token } = await submitResp.json();
    if (!token) throw new Error('Judge0 returned no submission token');

    for (let i = 0; i < 30; i++) {
      const r = await fetch(`${J0_BASE}/submissions/${token}?base64_encoded=true`);
      if (!r.ok) throw new Error('Judge0 status failed: HTTP ' + r.status);
      const data = await r.json();
      if (data.status && data.status.id >= 3) {
        return {
          engine: 'Judge0 CE',
          status: data.status,
          stdout: decodeBase64Utf8(data.stdout),
          stderr: decodeBase64Utf8(data.stderr),
          compile_output: decodeBase64Utf8(data.compile_output),
          message: decodeBase64Utf8(data.message)
        };
      }
      await new Promise(res => setTimeout(res, 1000));
    }
    throw new Error('Judge0 execution timed out');
  }

  async function getPistonRuntimes() {
    if (pistonRuntimesCache) return pistonRuntimesCache;
    const r = await fetch(`${PISTON_BASE}/runtimes`);
    if (!r.ok) throw new Error('Piston runtimes failed: HTTP ' + r.status);
    pistonRuntimesCache = await r.json();
    return pistonRuntimesCache;
  }

  async function runOnPiston(code, langKey, stdin = '') {
    const key = resolveLangKey(langKey);
    const aliases = LANGS[key]?.piston || [key];
    const runtimes = await getPistonRuntimes();

    let match = null;
    for (const alias of aliases) {
      match = runtimes.find(rt => rt.language === alias || (rt.aliases || []).includes(alias));
      if (match) break;
    }
    if (!match) throw new Error(`Piston API does not support "${key}"`);

    const resp = await fetch(`${PISTON_BASE}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: match.language,
        version: match.version,
        files: [{ content: code }],
        stdin: stdin || ''
      })
    });
    if (!resp.ok) throw new Error('Piston execute failed: HTTP ' + resp.status);
    const data = await resp.json();

    const compileErr = data.compile?.stderr || (data.compile?.code ? data.compile?.output : '');
    const stdout = data.run?.stdout || '';
    const stderr = data.run?.stderr || '';
    const exitCode = data.run?.code ?? 0;

    return {
      engine: `Piston (${match.language} ${match.version})`,
      status: { description: exitCode === 0 && !compileErr ? 'Accepted' : `Exit Code ${exitCode}` },
      stdout,
      stderr,
      compile_output: compileErr || '',
      message: data.message || ''
    };
  }

  async function runOnWandbox(code, langKey, stdin = '') {
    const key = resolveLangKey(langKey);
    const compiler = LANGS[key]?.wandbox;
    if (!compiler) throw new Error(`Wandbox does not support "${key}"`);

    const resp = await fetch(WANDBOX_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compiler,
        code,
        stdin: stdin || ''
      })
    });
    if (!resp.ok) throw new Error('Wandbox failed: HTTP ' + resp.status);
    const data = await resp.json();

    return {
      engine: `Wandbox (${compiler})`,
      status: { description: String(data.status) === '0' ? 'Accepted' : `Exit ${data.status ?? 'Done'}` },
      stdout: data.program_output || '',
      stderr: data.program_error || '',
      compile_output: data.compiler_error || '',
      message: ''
    };
  }

  async function runCodeWithEngine(code, langKey, stdin = '', preferredEngine = 'auto') {
    const key = resolveLangKey(langKey);
    const info = LANGS[key] || {};

    if (preferredEngine === 'judge0') return await runOnJudge0(code, key, stdin);
    if (preferredEngine === 'piston') return await runOnPiston(code, key, stdin);
    if (preferredEngine === 'wandbox') return await runOnWandbox(code, key, stdin);

    // Auto smart chain: try supported engines in order
    const chain = [];
    if (info.j0) chain.push(() => runOnJudge0(code, key, stdin));
    if (info.piston) chain.push(() => runOnPiston(code, key, stdin));
    if (info.wandbox) chain.push(() => runOnWandbox(code, key, stdin));
    if (!chain.length) chain.push(() => runOnPiston(code, key, stdin));

    let lastErr = null;
    for (const fn of chain) {
      try {
        return await fn();
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('All code execution engines failed');
  }

  window.NEBULA_LANGS = LANGS;
  window.resolveLangKey = resolveLangKey;
  window.runOnJudge0 = runOnJudge0;
  window.runOnPiston = runOnPiston;
  window.runOnWandbox = runOnWandbox;
  window.runCodeWithEngine = runCodeWithEngine;
})();
