// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
const vscode = require('vscode');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {

	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Visualflizer extension is now active!');

	// The command has been defined in the package.json file
	// Now provide the implementation of the command with  registerCommand
	// The commandId parameter must match the command field in package.json
	const disposable = vscode.commands.registerCommand('visualf.start', async function () {
		// Get the workspace folder
		const workspaceFolders = vscode.workspace.workspaceFolders;
		if (!workspaceFolders || workspaceFolders.length === 0) {
			vscode.window.showErrorMessage('No workspace folder open. Please open a folder first.');
			return;
		}

		const workspacePath = workspaceFolders[0].uri.fsPath;
		const extensionPath = context.extensionPath;
		// Use bundled index.js from extension folder
		const indexJsPath = path.join(extensionPath, 'index.js');
		const indexHtmlPath = path.join(workspacePath, 'index.html');

		// Check if index.js exists in extension folder
		if (!fs.existsSync(indexJsPath)) {
			vscode.window.showErrorMessage('index.js not found in extension folder.');
			return;
		}

		// Show progress notification
		vscode.window.showInformationMessage('Generating visualization...');

		// Execute index.js
		exec(`node "${indexJsPath}"`, { cwd: workspacePath }, (error, stdout, stderr) => {
			if (error) {
				console.error(`Error executing index.js: ${error.message}`);
				vscode.window.showErrorMessage(`Error generating visualization: ${error.message}`);
				return;
			}

			if (stderr) {
				console.error(`stderr: ${stderr}`);
			}

			if (stdout) {
				console.log(`stdout: ${stdout}`);
			}

			// Check if index.html was generated
			if (!fs.existsSync(indexHtmlPath)) {
				vscode.window.showErrorMessage('index.html was not generated. Check the console for errors.');
				return;
			}

			// Open the HTML file in a webview
			const panel = vscode.window.createWebviewPanel(
				'visualf',
				'visualf',
				vscode.ViewColumn.One,
				{
					enableScripts: true,
					retainContextWhenHidden: true
				}
			);

			// Read and set the HTML content
			const htmlContent = fs.readFileSync(indexHtmlPath, 'utf8');
			panel.webview.html = htmlContent;

			vscode.window.showInformationMessage('Visualization generated and opened!');
		});
	});

	context.subscriptions.push(disposable);
}

// This method is called when your extension is deactivated
function deactivate() { }

module.exports = {
	activate,
	deactivate
}
