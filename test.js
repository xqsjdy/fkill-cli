import process from 'node:process';
import childProcess from 'node:child_process';
import test from 'ava';
import {execa} from 'execa';
import delay from 'delay';
import noopProcess from 'noop-process';
import {processExists} from 'process-exists';
import getPort from 'get-port';
import {
	groupProcessesByName,
	renderGroupForDisplay,
	isGroupSelection,
	enhanceWithGroupChoices,
} from './interactive.js';

const noopProcessKilled = async (t, pid) => {
	// Ensure the noop process has time to exit
	await delay(100);
	t.false(await processExists(pid));
};

test('main', async t => {
	const {stdout} = await execa('./cli.js', ['--version']);
	t.true(stdout.length > 0);
});

test('pid', async t => {
	const pid = await noopProcess();
	await execa('./cli.js', ['--force', pid]);
	await noopProcessKilled(t, pid);
});

// TODO: Upgrading AVA to latest caused this to not finish. Unclear why.
// test('fuzzy search', async t => {
// 	const pid = await noopProcess({title: '!noo00oop@'});
// 	await execa('./cli.js', ['o00oop@']);
// 	await noopProcessKilled(t, pid);
// });

test('kill from port', async t => {
	const port = await getPort();
	const {pid} = childProcess.spawn('node', ['fixture.js', port]);
	await execa('./cli.js', ['--force', pid]);
	await noopProcessKilled(t, pid);
});

test('error when process is not found', async t => {
	await t.throwsAsync(
		execa('./cli.js', ['--force', 'notFoundProcess']),
		{message: /Killing process notFoundProcess failed: Process doesn't exist/},
	);
});

test('force killing process at unused port throws error', async t => {
	await t.throwsAsync(
		execa('./cli.js', ['--force', ':1337']),
		{message: /Killing process :1337 failed: Process doesn't exist/},
	);
});

test('silently force killing process at unused port exits with code 0', async t => {
	const {exitCode} = await execa('./cli.js', ['--force', '--silent', ':1337']);
	t.is(exitCode, 0);
});

// Case-sensitivity tests only work on Unix-like systems
// Windows process names work differently and don't support custom titles via noopProcess
if (process.platform !== 'win32') {
	test('default case-insensitive behavior', async t => {
		const pid = await noopProcess({title: 'DefaultCase'});
		await execa('./cli.js', ['--force', 'defaultcase']);
		await noopProcessKilled(t, pid);
	});

	test('case-sensitive flag makes matching case-sensitive', async t => {
		const pid = await noopProcess({title: 'CaseSensitive'});
		await t.throwsAsync(
			execa('./cli.js', ['--case-sensitive', '--force', 'casesensitive']),
			{message: /Killing process casesensitive failed/},
		);
		// Clean up the process
		await execa('./cli.js', ['--force', pid]);
	});

	test('smart-case with lowercase is case-insensitive', async t => {
		const pid = await noopProcess({title: 'SmartLower'});
		await execa('./cli.js', ['--smart-case', '--force', 'smartlower']);
		await noopProcessKilled(t, pid);
	});

	test('smart-case with uppercase is case-sensitive', async t => {
		const pid = await noopProcess({title: 'smartupper'});
		await t.throwsAsync(
			execa('./cli.js', ['--smart-case', '--force', 'SmartUpper']),
			{message: /Killing process SmartUpper failed/},
		);
		// Clean up the process
		await execa('./cli.js', ['--force', pid]);
	});
}

test('silent flag with -s shortflag works', async t => {
	const {exitCode} = await execa('./cli.js', ['-s', '--force', ':1337']);
	t.is(exitCode, 0);
});

test('groupProcessesByName groups processes with same name', t => {
	const processes = [
		{name: 'node', pid: 1},
		{name: 'node', pid: 2},
		{name: 'python', pid: 3},
	];
	const groups = groupProcessesByName(processes);
	t.is(groups.size, 2);
	t.true(groups.has('node'));
	t.true(groups.has('python'));
	t.is(groups.get('node').length, 2);
	t.is(groups.get('python').length, 1);
});

test('renderGroupForDisplay creates a group choice', t => {
	const processes = [
		{
			name: 'node',
			pid: 1,
			cpu: 10,
			memory: 5,
		},
		{
			name: 'node',
			pid: 2,
			cpu: 20,
			memory: 10,
		},
	];
	const choice = renderGroupForDisplay('node', processes, 1, 3);
	t.true(isGroupSelection(choice.value));
	t.is(choice.value.name, 'node');
	t.is(choice.value.processes.length, 2);
	t.regex(choice.name, /node/);
	t.regex(choice.name, /\(2\)/);
});

test('isGroupSelection detects group values correctly', t => {
	t.true(isGroupSelection({__group: true, name: 'test', processes: []}));
	t.false(isGroupSelection({name: 'test'}));
	t.false(isGroupSelection('pid123'));
	t.false(isGroupSelection(123));
	t.false(isGroupSelection(null));
	t.false(isGroupSelection(undefined));
});

test('enhanceWithGroupChoices creates groups for duplicate names', t => {
	const processList = [
		{
			name: 'node',
			pid: 1,
			cpu: 0,
			memory: 0,
			ports: [],
			cmd: 'node',
		},
		{
			name: 'node',
			pid: 2,
			cpu: 0,
			memory: 0,
			ports: [],
			cmd: 'node',
		},
		{
			name: 'python',
			pid: 3,
			cpu: 0,
			memory: 0,
			ports: [],
			cmd: 'python',
		},
	];
	const choices = enhanceWithGroupChoices(processList, 'node', {}, {memoryThreshold: 1, cpuThreshold: 3});
	t.true(choices.length > 0);
	// First choice should be the group (node has 2 processes)
	t.true(isGroupSelection(choices[0].value));
	t.is(choices[0].value.name, 'node');
});
