const fs = require('fs');
const path = require('path');

/**
 * Load and parse .gitignore file
 * @param {string} basePath The base directory path
 * @returns {Array} Array of ignore patterns
 */
function loadGitignore(basePath) {
  try {
    const gitignorePath = path.join(basePath, '.gitignore');
    if (!fs.existsSync(gitignorePath)) {
      return [];
    }

    const content = fs.readFileSync(gitignorePath, 'utf8');
    return content
      .split('\n')
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'));
  } catch (error) {
    console.error('Error loading .gitignore:', error.message);
    return [];
  }
}

/**
 * Check if a path should be ignored based on gitignore patterns
 * @param {string} relativePath The relative path to check
 * @param {Array} ignorePatterns Array of gitignore patterns
 * @returns {boolean} True if the path should be ignored
 */
function shouldIgnore(relativePath, ignorePatterns) {
  // Normalize path separators to forward slashes for pattern matching
  const normalizedPath = relativePath.replace(/\\/g, '/');

  // Separate negation patterns (starting with !) from regular patterns
  const regularPatterns = [];
  const negationPatterns = [];

  for (const pattern of ignorePatterns) {
    if (pattern.startsWith('!')) {
      negationPatterns.push(pattern.substring(1)); // Remove the !
    } else {
      regularPatterns.push(pattern);
    }
  }

  // First check if any regular pattern matches
  let isIgnored = false;

  for (const pattern of regularPatterns) {
    if (matchesPattern(normalizedPath, pattern)) {
      isIgnored = true;
      break;
    }
  }

  // If ignored, check if any negation pattern overrides it
  if (isIgnored) {
    for (const pattern of negationPatterns) {
      if (matchesPattern(normalizedPath, pattern)) {
        isIgnored = false; // Negation pattern overrides
        break;
      }
    }
  }

  return isIgnored;
}

/**
 * Check if a path matches a gitignore pattern
 * @param {string} normalizedPath The normalized path to check
 * @param {string} pattern The gitignore pattern
 * @returns {boolean} True if the path matches the pattern
 */
function matchesPattern(normalizedPath, pattern) {
  // Convert gitignore pattern to regex
  let regexPattern = pattern
    .replace(/\./g, '\\.')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');

  // Handle root-level patterns (starting with /)
  if (pattern.startsWith('/')) {
    // Match from the beginning of the path
    regexPattern = '^' + regexPattern.substring(1);
  } else {
    // Match anywhere in the path, but allow for directory boundaries
    regexPattern = '(^|/)' + regexPattern;
  }

  // Handle directory patterns (ending with /)
  if (pattern.endsWith('/')) {
    // Match directory and everything inside it
    regexPattern = regexPattern.substring(0, regexPattern.length - 1) + '(/.*)?$';
  } else {
    // Match the exact path or as a directory
    regexPattern = regexPattern + '(/.*)?$';
  }

  const regex = new RegExp(regexPattern);
  return regex.test(normalizedPath) || regex.test('/' + normalizedPath);
}

/**
 * Recursively get all files from a directory
 * @param {string} dir The directory to search
 * @param {string} basePath The base path for relative paths
 * @param {Array} ignorePatterns Array of gitignore patterns
 * @returns {Array} Array of file information
 */
function getAllFiles(dir, basePath, ignorePatterns = [], allFiles = []) {
  try {
    let files = [];
    const items = fs.readdirSync(dir);

    for (const item of items) {
      try {
        // console.log('item:', item);
        // Skip directories starting with .
        if (item.startsWith('.')) {
          continue;
        }

        const fullPath = path.join(dir, item);
        const stat = fs.statSync(fullPath);
        const relativePath = path.relative(basePath, fullPath);

        // Check if this path should be ignored
        if (shouldIgnore(relativePath, ignorePatterns)) {
          continue;
        }

        if (stat.isDirectory()) {
          console.log('fullPath:', fullPath);
          // Recursively get files from subdirectories
          files = files.concat(getAllFiles(fullPath, basePath, ignorePatterns, allFiles));
        } else {
          // It's a file, add it to the list (imports will be filled later)
          const fileInfo = {
            name: item,
            path: fullPath,
            relativePath: relativePath,
            imports: [], // Will be filled after all files are collected
          };

          files.push(fileInfo);
          allFiles.push(fileInfo); // Keep reference for import resolution
        }
      } catch (error) {
        console.error(`Error processing file/directory ${item} in ${dir}:`, error.message);
        continue;
      }
    }

    return files;
  } catch (error) {
    console.error(`Error reading directory ${dir}:`, error.message);
    return [];
  }
}

/**
 * Resolve an import path to an actual file and normalize it
 * @param {string} importPath The import path from the code
 * @param {string} fromFileDir The directory of the file that imports
 * @param {string} basePath The base path of the project
 * @param {Array} allFiles Array of all file objects with their paths
 * @returns {string|null} Normalized import path (relative to base, with extension) or null if not found
 */
function resolveImportPath(importPath, fromFileDir, basePath, allFiles) {
  try {
    // Skip node_modules and other external packages
    if (!importPath.startsWith('.') && !path.isAbsolute(importPath)) {
      return null; // External package, skip
    }

    const jsExtensions = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

    // Resolve the import path relative to the importing file's directory
    let resolvedPath;
    if (path.isAbsolute(importPath)) {
      resolvedPath = importPath;
    } else {
      resolvedPath = path.resolve(fromFileDir, importPath);
    }

    // Try to find the actual file (with or without extension)
    let actualFile = null;

    // First, try the exact path
    if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
      actualFile = resolvedPath;
    } else {
      // Try with extensions
      for (const ext of jsExtensions) {
        const pathWithExt = resolvedPath + ext;
        if (fs.existsSync(pathWithExt) && fs.statSync(pathWithExt).isFile()) {
          actualFile = pathWithExt;
          break;
        }
      }

      // If still not found, try as a directory with index file
      if (!actualFile && fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
        for (const ext of jsExtensions) {
          const indexPath = path.join(resolvedPath, 'index' + ext);
          if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
            actualFile = indexPath;
            break;
          }
        }
      }
    }

    if (!actualFile) {
      return null; // Could not resolve
    }

    // Convert to relative path from basePath
    let relativePath = path.relative(basePath, actualFile);

    // Normalize path separators to forward slashes
    relativePath = relativePath.replace(/\\/g, '/');

    // Keep the extension (don't remove it)
    return relativePath;
  } catch (error) {
    console.error(`Error resolving import path ${importPath}:`, error.message);
    return null;
  }
}

/**
 * Extract imports from a TypeScript or JavaScript file
 * @param {string} filePath Path to the file
 * @param {string} basePath The base path of the project
 * @param {Array} allFiles Array of all file objects with their paths
 * @returns {Array} Array of normalized imported module paths
 */
function extractImports(filePath, basePath, allFiles) {
  const jsExtensions = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];
  const ext = path.extname(filePath).toLowerCase();

  if (!jsExtensions.includes(ext)) {
    return [];
  }

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const imports = [];
    const fromFileDir = path.dirname(filePath);

    // ES6 import statements with 'from' - matches: import ... from 'module'
    const es6ImportFromRegex = /import\s+.*?\s+from\s+['"]([^'"]+)['"]/g;

    // Side-effect imports - matches: import 'module'
    const sideEffectImportRegex = /^import\s+['"]([^'"]+)['"]/gm;

    // CommonJS require - matches: require('module') or require("module")
    const requireRegex = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

    // Dynamic import - matches: import('module')
    const dynamicImportRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

    let match;
    const foundImports = new Set();

    // Extract ES6 imports with 'from'
    while ((match = es6ImportFromRegex.exec(content)) !== null) {
      const modulePath = match[1];
      const resolved = resolveImportPath(modulePath, fromFileDir, basePath, allFiles);
      if (resolved && !foundImports.has(resolved)) {
        foundImports.add(resolved);
        imports.push(resolved);
      }
    }

    // Extract side-effect imports (import 'module' without from)
    while ((match = sideEffectImportRegex.exec(content)) !== null) {
      const modulePath = match[1];
      const resolved = resolveImportPath(modulePath, fromFileDir, basePath, allFiles);
      if (resolved && !foundImports.has(resolved)) {
        foundImports.add(resolved);
        imports.push(resolved);
      }
    }

    // Extract require statements
    while ((match = requireRegex.exec(content)) !== null) {
      const modulePath = match[1];
      const resolved = resolveImportPath(modulePath, fromFileDir, basePath, allFiles);
      if (resolved && !foundImports.has(resolved)) {
        foundImports.add(resolved);
        imports.push(resolved);
      }
    }

    // Extract dynamic imports
    while ((match = dynamicImportRegex.exec(content)) !== null) {
      const modulePath = match[1];
      const resolved = resolveImportPath(modulePath, fromFileDir, basePath, allFiles);
      if (resolved && !foundImports.has(resolved)) {
        foundImports.add(resolved);
        imports.push(resolved);
      }
    }

    return imports;
  } catch (error) {
    console.error(`Error extracting imports from ${filePath}:`, error.message);
    return [];
  }
}

/**
 * Extract style from existing index.html
 * @param {string} htmlPath Path to the HTML file
 * @returns {string} The style content
 */
function extractStyle(htmlPath) {
  try {
    // Check if file exists first
    if (!fs.existsSync(htmlPath)) {
      // File doesn't exist, return default style
      return `body {
  background-color: #fff;
  background-image: radial-gradient(circle, #ccc 1px, transparent 1px);
  background-size: 20px 20px;
  color: #000;
}`;
    }

    const htmlContent = fs.readFileSync(htmlPath, 'utf8');
    const styleMatch = htmlContent.match(/<style>([\s\S]*?)<\/style>/);
    return styleMatch ? styleMatch[1].trim() : '';
  } catch (error) {
    console.error('Error reading existing index.html for styles, using default:', error.message);
    return `body {
  background-color: #fff;
  background-image: radial-gradient(circle, #ccc 1px, transparent 1px);
  background-size: 20px 20px;
  color: #000;
}`;
  }
}

/**
 * Main function that generates index.html
 */
function generateIndexHtml() {
  try {
    const currentDir = process.cwd();
    console.log('Scanning directory:', currentDir);

    // Load .gitignore patterns if it exists
    const ignorePatterns = loadGitignore(currentDir);
    if (ignorePatterns.length > 0) {
      console.log(`Loaded ${ignorePatterns.length} ignore patterns from .gitignore`);
    }

    // Get all files recursively (ignoring . folders and gitignore patterns)
    const allFilesList = [];
    const files = getAllFiles(currentDir, currentDir, ignorePatterns, allFilesList);
    console.log(`Found ${files.length} files`);

    // Now process imports for each file (with access to all files for resolution)
    for (const file of allFilesList) {
      try {
        file.imports = extractImports(file.path, currentDir, allFilesList);
      } catch (error) {
        console.error(`Error processing imports for ${file.path}:`, error.message);
        file.imports = [];
      }
    }

    // Extract style from existing index.html
    const style = extractStyle(path.join(currentDir, 'index.html'));

    // Define the processFiles function outside the template string
    const processFilesFunction = function processFiles(files) {
      const body = document.body;

      // Create tooltip element
      const tooltip = document.createElement('div');
      tooltip.className = 'arrow-tooltip';
      document.body.appendChild(tooltip);

      // Create SVG container for arrows
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'arrows-container');
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '100%');

      // Create arrow marker definition
      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
      marker.setAttribute('id', 'arrowhead');
      marker.setAttribute('markerWidth', '10');
      marker.setAttribute('markerHeight', '10');
      marker.setAttribute('refX', '9');
      marker.setAttribute('refY', '3');
      marker.setAttribute('orient', 'auto');
      const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      polygon.setAttribute('points', '0 0, 10 3, 0 6');
      polygon.setAttribute('fill', '#666');
      marker.appendChild(polygon);
      defs.appendChild(marker);
      svg.appendChild(defs);
      body.appendChild(svg);

      // Store cards by their file path for easy lookup
      const cardsByPath = new Map();
      const cards = [];
      let updateAllArrows = null; // Will be defined later

      // Build dependency graph and calculate layout positions
      function calculateLayout(files) {
        // Create a map of file paths to indices
        const filePathToIndex = new Map();
        files.forEach((file, index) => {
          const filePath = file.relativePath.replace(/\\\\/g, '/');
          filePathToIndex.set(filePath, index);
        });

        // Calculate depth for each file (how many levels deep in the dependency tree)
        const depths = new Array(files.length).fill(-1);
        const visited = new Set();

        function calculateDepth(index) {
          if (depths[index] !== -1) return depths[index];
          if (visited.has(index)) {
            // Circular dependency, assign depth 0
            depths[index] = 0;
            return 0;
          }

          visited.add(index);
          const file = files[index];
          let maxDepth = 0;

          if (file.imports && file.imports.length > 0) {
            for (const importPath of file.imports) {
              // Try to find the imported file
              let targetIndex = null;
              if (filePathToIndex.has(importPath)) {
                targetIndex = filePathToIndex.get(importPath);
              } else {
                // Try matching by filename
                const importFileName = importPath.split('/').pop();
                for (const [path, idx] of filePathToIndex.entries()) {
                  const pathFileName = path.split('/').pop();
                  if (pathFileName === importFileName) {
                    targetIndex = idx;
                    break;
                  }
                }
              }

              if (targetIndex !== null && targetIndex !== index) {
                const targetDepth = calculateDepth(targetIndex);
                maxDepth = Math.max(maxDepth, targetDepth + 1);
              }
            }
          }

          depths[index] = maxDepth;
          visited.delete(index);
          return maxDepth;
        }

        // Calculate depths for all files
        files.forEach((file, index) => {
          calculateDepth(index);
        });

        // Group files by depth
        const layers = new Map();
        files.forEach((file, index) => {
          const depth = depths[index];
          if (!layers.has(depth)) {
            layers.set(depth, []);
          }
          layers.get(depth).push(index);
        });

        // Calculate positions (horizontal layout)
        const positions = new Array(files.length);
        const layerWidth = 200; // Horizontal spacing between layers
        const cardWidth = 150;
        const cardHeight = 80;
        const verticalSpacing = 100; // Vertical spacing within a layer
        const startX = 50;
        const startY = 50;

        // Sort layers by depth
        const sortedLayers = Array.from(layers.entries()).sort((a, b) => a[0] - b[0]);

        sortedLayers.forEach(([depth, indices]) => {
          const layerX = startX + (depth * layerWidth);
          const layerHeight = indices.length * verticalSpacing;
          const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
          const layerStartY = startY + Math.max(0, (viewportHeight - layerHeight) / 2);

          indices.forEach((fileIndex, positionInLayer) => {
            positions[fileIndex] = {
              x: layerX,
              y: layerStartY + (positionInLayer * verticalSpacing)
            };
          });
        });

        return positions;
      }

      // Filter files: only keep files that import something OR are imported by something
      // Build reverse dependency map (which files import which files)
      const importedBy = new Map(); // file path -> array of files that import it
      const filePathToIndex = new Map();

      files.forEach((file, index) => {
        const filePath = file.relativePath.replace(/\\\\/g, '/');
        filePathToIndex.set(filePath, index);
      });

      // Build the reverse dependency map
      files.forEach((file, index) => {
        if (file.imports && file.imports.length > 0) {
          file.imports.forEach(importPath => {
            // Try to find the imported file
            let targetIndex = null;
            if (filePathToIndex.has(importPath)) {
              targetIndex = filePathToIndex.get(importPath);
            } else {
              // Try matching by filename
              const importFileName = importPath.split('/').pop();
              for (const [path, idx] of filePathToIndex.entries()) {
                const pathFileName = path.split('/').pop();
                if (pathFileName === importFileName) {
                  targetIndex = idx;
                  break;
                }
              }
            }

            if (targetIndex !== null && targetIndex !== index) {
              const targetFile = files[targetIndex];
              const targetPath = targetFile.relativePath.replace(/\\\\/g, '/');
              if (!importedBy.has(targetPath)) {
                importedBy.set(targetPath, []);
              }
              importedBy.get(targetPath).push(file);
            }
          });
        }
      });

      // Filter files: keep only files that have imports OR are imported by someone
      const filteredFiles = files.filter((file, index) => {
        const filePath = file.relativePath.replace(/\\\\/g, '/');
        const hasImports = file.imports && file.imports.length > 0;
        const isImported = importedBy.has(filePath);
        return hasImports || isImported;
      });

      // Create a map from original index to filtered index
      const originalToFiltered = new Map();
      filteredFiles.forEach((file, filteredIndex) => {
        const originalIndex = files.indexOf(file);
        originalToFiltered.set(originalIndex, filteredIndex);
      });

      // Calculate positions based on imports (using filtered files)
      const positions = calculateLayout(filteredFiles);

      filteredFiles.forEach((file, index) => {
        // Create card element
        const card = document.createElement('div');
        card.className = 'card';
        card.draggable = true;
        card.dataset.fileIndex = index;

        // Set initial position based on layout
        const pos = positions[index] || { x: 50, y: 50 };
        card.style.left = pos.x + 'px';
        card.style.top = pos.y + 'px';

        // Function to get file type icon
        function getFileIcon(fileName) {
          const ext = fileName.split('.').pop().toLowerCase();
          const icons = {
            'ts': '📘',
            'tsx': '⚛️',
            'js': '📜',
            'jsx': '⚛️',
            'json': '📋',
            'html': '🌐',
            'css': '🎨',
            'scss': '🎨',
            'sass': '🎨',
            'md': '📝',
            'py': '🐍',
            'java': '☕',
            'cpp': '⚙️',
            'c': '⚙️',
            'go': '🐹',
            'rs': '🦀',
            'php': '🐘',
            'rb': '💎',
            'swift': '🐦',
            'kt': '🔷',
            'vue': '💚',
            'svelte': '🧡',
            'xml': '📄',
            'yaml': '📄',
            'yml': '📄',
            'toml': '📄',
            'ini': '📄',
            'sh': '💻',
            'bash': '💻',
            'zsh': '💻',
            'fish': '💻',
            'ps1': '💻',
            'bat': '💻',
            'cmd': '💻'
          };
          return icons[ext] || '📄';
        }

        // Create card content
        // Extract folder path (relative path without filename)
        const normalizedPath = file.relativePath.replace(/\\\\/g, '/');
        const lastSlashIndex = normalizedPath.lastIndexOf('/');
        const folderPath = lastSlashIndex !== -1 ? normalizedPath.substring(0, lastSlashIndex) : '';

        // Add file type icon
        const cardIcon = document.createElement('div');
        cardIcon.className = 'card-icon';
        cardIcon.textContent = getFileIcon(file.name);
        card.appendChild(cardIcon);

        // Add folder path if it exists
        if (folderPath) {
          const cardFolder = document.createElement('div');
          cardFolder.className = 'card-folder';
          cardFolder.textContent = folderPath;
          card.appendChild(cardFolder);
        }

        const cardName = document.createElement('div');
        cardName.className = 'card-name';
        cardName.textContent = file.name;
        card.appendChild(cardName);

        // Drag and drop functionality
        let isDragging = false;
        let startX;
        let startY;
        let initialLeft;
        let initialTop;

        card.addEventListener('mousedown', dragStart);
        card.addEventListener('touchstart', dragStart);

        function dragStart(e) {
          e.preventDefault();
          isDragging = true;
          card.classList.add('dragging');

          // Get initial mouse/touch position
          if (e.type === 'touchstart') {
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
          } else {
            startX = e.clientX;
            startY = e.clientY;
          }

          // Get initial card position
          initialLeft = parseInt(card.style.left) || 0;
          initialTop = parseInt(card.style.top) || 0;

          document.addEventListener('mousemove', drag);
          document.addEventListener('touchmove', drag);
          document.addEventListener('mouseup', dragEnd);
          document.addEventListener('touchend', dragEnd);
        }

        function drag(e) {
          if (!isDragging) return;
          e.preventDefault();

          let currentX, currentY;
          if (e.type === 'touchmove') {
            currentX = e.touches[0].clientX;
            currentY = e.touches[0].clientY;
          } else {
            currentX = e.clientX;
            currentY = e.clientY;
          }

          // Calculate new position
          const deltaX = currentX - startX;
          const deltaY = currentY - startY;

          card.style.left = (initialLeft + deltaX) + 'px';
          card.style.top = (initialTop + deltaY) + 'px';

          // Update arrows during drag
          if (updateAllArrows) {
            updateAllArrows();
          }
        }

        function dragEnd(e) {
          if (!isDragging) return;
          isDragging = false;
          card.classList.remove('dragging');

          document.removeEventListener('mousemove', drag);
          document.removeEventListener('touchmove', drag);
          document.removeEventListener('mouseup', dragEnd);
          document.removeEventListener('touchend', dragEnd);

          // Update arrows after drag ends
          if (updateAllArrows) {
            updateAllArrows();
          }
        }

        // Add card to body
        body.appendChild(card);

        // Store card reference
        cards.push(card);
        // Store by relativePath for import matching
        const filePath = file.relativePath.replace(/\\\\/g, '/');
        cardsByPath.set(filePath, card);
      });

      // Function to get card center position
      function getCardCenter(card) {
        const rect = card.getBoundingClientRect();
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2
        };
      }

      // Function to update arrow position
      // Arrow goes from exported file (fromCard) to importing file (toCard)
      function updateArrow(arrowElement, fromCard, toCard) {
        const from = getCardCenter(fromCard);
        const to = getCardCenter(toCard);

        // Calculate arrow path (from right edge of exported file to left edge of importing file)
        const fromRect = fromCard.getBoundingClientRect();
        const toRect = toCard.getBoundingClientRect();

        const startX = fromRect.right;
        const startY = fromRect.top + fromRect.height / 2;
        const endX = toRect.left;
        const endY = toRect.top + toRect.height / 2;

        // Create curved path
        const midX = (startX + endX) / 2;
        const path = 'M ' + startX + ' ' + startY + ' Q ' + midX + ' ' + startY + ' ' + midX + ' ' + ((startY + endY) / 2) + ' T ' + endX + ' ' + endY;

        arrowElement.setAttribute('d', path);
      }

      // Create arrows based on imports (using filtered files)
      const arrows = [];
      filteredFiles.forEach((file, index) => {
        if (!file.imports || file.imports.length === 0) return;

        const sourceCard = cards[index];
        if (!sourceCard) return;

        file.imports.forEach(importPath => {
          // Import path is already normalized (e.g., "parent.ts" or "FOLDER/secondChild.ts")
          // Try to find the target card by matching the import path
          let targetCard = null;

          // First try exact match
          if (cardsByPath.has(importPath)) {
            targetCard = cardsByPath.get(importPath);
          } else {
            // Try matching by filename (in case paths don't match exactly)
            const importFileName = importPath.split('/').pop();
            for (const [path, card] of cardsByPath.entries()) {
              const pathFileName = path.split('/').pop();
              if (pathFileName === importFileName) {
                targetCard = card;
                break;
              }
            }
          }

          if (targetCard && targetCard !== sourceCard) {
            // Find the exported file (target file that is being imported)
            // The targetCard corresponds to the imported file
            let exportedFile = null;
            // Try to find the file by matching the importPath (in filtered files)
            if (cardsByPath.has(importPath)) {
              const fileIndex = filteredFiles.findIndex(f => {
                const filePath = f.relativePath.replace(/\\\\/g, '/');
                return filePath === importPath;
              });
              if (fileIndex !== -1) {
                exportedFile = filteredFiles[fileIndex];
              }
            } else {
              // Try matching by filename
              const importFileName = importPath.split('/').pop();
              const fileIndex = filteredFiles.findIndex(f => {
                const fileName = f.name;
                return fileName === importFileName;
              });
              if (fileIndex !== -1) {
                exportedFile = filteredFiles[fileIndex];
              }
            }

            // Create arrow (from exported file to importing file)
            const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            arrow.setAttribute('class', 'arrow');
            arrow.setAttribute('pointer-events', 'stroke'); // Enable pointer events on the stroke
            updateArrow(arrow, targetCard, sourceCard); // Reversed: from exported to importing
            svg.appendChild(arrow);

            // Store file info with arrow for tooltip
            arrows.push({
              arrow,
              from: targetCard,  // Exported file
              to: sourceCard,    // Importing file
              exportedFile: exportedFile,
              importingFile: file,
              importPath: importPath
            });

            // Add hover events to show tooltip
            arrow.addEventListener('mouseenter', function (e) {
              showArrowTooltip(e, exportedFile, file, importPath);
            });

            arrow.addEventListener('mousemove', function (e) {
              updateTooltipPosition(e);
            });

            arrow.addEventListener('mouseleave', function () {
              hideArrowTooltip();
            });
          }
        });
      });

      // Function to show tooltip on arrow hover
      function showArrowTooltip(event, exportedFile, importingFile, importPath) {
        tooltip.innerHTML = '';

        // Add title showing the export relationship
        const title = document.createElement('div');
        title.className = 'arrow-tooltip-title';
        if (exportedFile) {
          title.textContent = exportedFile.name + ' → ' + importingFile.name;
        } else {
          title.textContent = importPath + ' → ' + importingFile.name;
        }
        tooltip.appendChild(title);

        // Add description
        const description = document.createElement('div');
        description.style.marginTop = '6px';
        description.style.fontSize = '11px';
        description.style.color = '#666';
        if (exportedFile) {
          description.textContent = importingFile.name + ' imports from ' + exportedFile.name;
        } else {
          description.textContent = importingFile.name + ' imports ' + importPath;
        }
        tooltip.appendChild(description);

        tooltip.classList.add('show');
        updateTooltipPosition(event);
      }

      // Function to update tooltip position
      function updateTooltipPosition(event) {
        const mouseX = event.clientX || (event.touches && event.touches[0].clientX);
        const mouseY = event.clientY || (event.touches && event.touches[0].clientY);

        tooltip.style.left = (mouseX + 15) + 'px';
        tooltip.style.top = (mouseY + 15) + 'px';

        // Adjust if tooltip goes off screen
        const rect = tooltip.getBoundingClientRect();
        if (rect.right > window.innerWidth) {
          tooltip.style.left = (mouseX - rect.width - 15) + 'px';
        }
        if (rect.bottom > window.innerHeight) {
          tooltip.style.top = (mouseY - rect.height - 15) + 'px';
        }
      }

      // Function to hide tooltip
      function hideArrowTooltip() {
        tooltip.classList.remove('show');
      }

      // Function to update all arrows
      updateAllArrows = function () {
        arrows.forEach(({ arrow, from, to }) => {
          updateArrow(arrow, from, to);
        });
      };

      // Update arrows on window resize
      window.addEventListener('resize', updateAllArrows);

      // Update arrows on scroll
      window.addEventListener('scroll', updateAllArrows, true);
      document.addEventListener('scroll', updateAllArrows, true);

      // Initial arrow update
      setTimeout(updateAllArrows, 100);
    };

    // Generate the HTML content
    const htmlContent = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Visualflizer</title>
    <style>
      ${style}

      *{
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: sans-serif;
      }
      
      body {
        margin: 0;
        padding: 20px;
        min-height: 100vh;
        position: relative;
      }
      
      .card {
        position: absolute;
        width: 150px;
        height: 80px;
        background-color: #fff;
        border: none;
        padding: 10px;
        cursor: move;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        user-select: none;
        transition: box-shadow 0.2s;
        z-index: 10;
      }
      
      .card:hover {
        box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
      }
      
      .card.dragging {
        opacity: 0.5;
        z-index: 1000;
      }
      
      .card-icon {
        font-size: 20px;
        text-align: center;
        margin-bottom: 4px;
        line-height: 1;
      }
      
      .card-folder {
        font-size: 10px;
        color: #999;
        text-align: center;
        word-break: break-word;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-bottom: 4px;
        max-width: 100%;
      }
      
      .card-name {
        font-size: 14px;
        font-weight: 500;
        text-align: center;
        word-break: break-word;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      
      .arrows-container {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 1;
      }
      
      .arrow {
        stroke: #666;
        stroke-width: 2;
        fill: none;
        marker-end: url(#arrowhead);
        cursor: pointer;
        pointer-events: stroke;
      }
      
      .arrow:hover {
        stroke: #333;
        stroke-width: 3;
      }
      
      .arrow-tooltip {
        position: fixed;
        background-color: #fff;
        border: 2px solid #333;
        border-radius: 4px;
        padding: 8px 12px;
        box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
        z-index: 10000;
        pointer-events: none;
        font-size: 12px;
        max-width: 300px;
        display: none;
      }
      
      .arrow-tooltip.show {
        display: block;
      }
      
      .arrow-tooltip-title {
        font-weight: bold;
        margin-bottom: 6px;
        color: #333;
        border-bottom: 1px solid #ccc;
        padding-bottom: 4px;
      }
      
      .arrow-tooltip-list {
        list-style: none;
        padding: 0;
        margin: 0;
      }
      
      .arrow-tooltip-list li {
        padding: 2px 0;
        color: #666;
      }
    </style>
  </head>
  <body>
    <script type="module">
      // Array of all files (generated by index.js)
      const files = ${JSON.stringify(files, null, 2)};

      // Process files function (defined in index.js)
      ${processFilesFunction.toString()}

      // Execute the function with the files array
      processFiles(files);
    </script>
  </body>
</html>
`;

    // Write the generated HTML to index.html
    try {
      fs.writeFileSync(path.join(currentDir, 'index.html'), htmlContent, 'utf8');
      console.log('Generated index.html successfully!');
    } catch (error) {
      console.error('Error writing index.html:', error.message);
      throw error;
    }
  } catch (error) {
    console.error('Error generating index.html:', error.message);
    process.exit(1);
  }
}

// Execute the main function
try {
  generateIndexHtml();
} catch (error) {
  console.error('Fatal error:', error.message);
  process.exit(1);
}

