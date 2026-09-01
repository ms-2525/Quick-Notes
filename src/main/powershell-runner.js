const path = require('path');
const { spawn } = require('child_process');

function executePowerShellFile(scriptPath, args, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
        console.log(
            `[dock] Running PowerShell helper: ${path.basename(scriptPath)} ${args.slice(0, 6).join(' ')}`
        );
        const ps = spawn('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            scriptPath,
            ...args,
        ]);

        let output = '';
        let error = '';

        ps.stdout.on('data', data => {
            output += data.toString();
        });
        ps.stderr.on('data', data => {
            error += data.toString();
        });

        const timeout = setTimeout(() => {
            ps.kill();
            reject(new Error(`PowerShell execution timeout (${timeoutMs}ms)`));
        }, timeoutMs);

        ps.on('close', code => {
            clearTimeout(timeout);
            if (code === 0) {
                resolve(output.trim());
            } else {
                reject(new Error(`PowerShell exited with code ${code}: ${error}`));
            }
        });

        ps.on('error', err => {
            clearTimeout(timeout);
            reject(err);
        });
    });
}

module.exports = { executePowerShellFile };
