const HISTORY_KEY = "renameLayersFromChildren"

figma.showUI(__html__, { width: 320, height: 540 });

function getAvailableLayers() {
  const selection = figma.currentPage.selection;
  const layersMap = new Map<string, string>(); // name -> type

  for (const node of selection) {
    if ('findAll' in node) {
      const descendants = node.findAll(() => true);
      for (const d of descendants) {
        if (!layersMap.has(d.name)) {
          layersMap.set(d.name, d.type);
        }
      }
    }
  }

  return Array.from(layersMap.entries()).map(([name, type]) => ({ name, type }));
}

figma.clientStorage.getAsync(HISTORY_KEY).then(history => {
  const savedCasing = figma.root.getPluginData('casing') || 'PascalCase';
  figma.ui.postMessage({
    type: 'init',
    history: history || [],
    casing: savedCasing,
    availableLayers: getAvailableLayers()
  });
});

figma.on('selectionchange', () => {
  figma.ui.postMessage({
    type: 'update-layers',
    availableLayers: getAvailableLayers()
  });
});

function applyCasing(str: string, casing: string): string {
  const spaced = str.replace(/([a-z])([A-Z])/g, "$1 $2");
  const words = spaced.match(/[a-zA-Z0-9]+/g) || [];
  if (words.length === 0) return '';

  if (casing === 'PascalCase') {
    return words.map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
  } else if (casing === 'camelCase') {
    return words.map((w, i) => i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
  } else if (casing === 'kebab-case') {
    return words.map(w => w.toLowerCase()).join('-');
  } else if (casing === 'snake_case') {
    return words.map(w => w.toLowerCase()).join('_');
  }
  return str;
}

function extractRequiredLayers(template: string): Set<string> {
  const regex = /\{([^}]+)\}\.(content|layer)/g;
  let match;
  const requiredLayers = new Set<string>();
  while ((match = regex.exec(template)) !== null) {
    requiredLayers.add(match[1]);
  }
  return requiredLayers;
}

function buildDescendantsMap(node: SceneNode & ChildrenMixin, requiredLayers: Set<string>): Map<string, SceneNode> {
  const descendantsMap = new Map<string, SceneNode>();
  const descendants = node.findAll(n => requiredLayers.has(n.name));
  for (const d of descendants) {
    if (!descendantsMap.has(d.name)) {
      descendantsMap.set(d.name, d);
    }
  }
  return descendantsMap;
}

function renameNode(
  node: SceneNode,
  template: string,
  descendantsMap: Map<string, SceneNode>,
  casing: string
): boolean {
  let allFound = true;
  const newName = template.replace(/\{([^}]+)\}\.(content|layer)/g, (fullMatch, layerName, prop) => {
    const childNode = descendantsMap.get(layerName);
    if (!childNode) {
      allFound = false;
      return fullMatch;
    }

    if (prop === 'layer') {
      return childNode.name;
    }
    if (prop === 'content') {
      if (childNode.type === 'TEXT') {
        return applyCasing((childNode as TextNode).characters, casing);
      }
      else if (childNode.type === "TEXT_PATH") {
        return applyCasing((childNode as TextPathNode).characters, casing);
     } else {
        allFound = false;
        return fullMatch;
      }
    }
    return fullMatch;
  });

  if (allFound) {
    node.name = newName;
    return true;
  }
  return false;
}

function saveHistory(template: string, casing: string) {
  figma.clientStorage.getAsync(HISTORY_KEY).then(history => {
    let newHistory = Array.isArray(history) ? history : [];
    newHistory = newHistory.filter(h => {
      if (typeof h === 'string') return h !== template;
      return h.template !== template;
    });
    newHistory.unshift({ template, casing });
    if (newHistory.length > 5) {
      newHistory = newHistory.slice(0, 5);
    }
    figma.clientStorage.setAsync(HISTORY_KEY, newHistory).then(() => {
      figma.closePlugin();
    });
  });
}

figma.ui.onmessage = (msg: { type: string, template?: string, casing?: string }) => {
  if (msg.type === 'cancel') {
    figma.closePlugin();
    return;
  }

  // msg.type is definitely `rename-layers`.
  const template = msg.template;
  const casing = msg.casing || 'PascalCase';
  figma.root.setPluginData('casing', casing);

  if (!template) {
    figma.notify("Please enter a template.");
    return;
  }

  const selection = figma.currentPage.selection;
  if (selection.length === 0) {
    figma.notify("Please select at least one layer.");
    return;
  }

  const requiredLayers = extractRequiredLayers(template);
  let modifiedCount = 0;

  for (const node of selection) {
    if (!('findAll' in node)) continue;

    const descendantsMap = buildDescendantsMap(node, requiredLayers);
    const success = renameNode(node, template, descendantsMap, casing);

    if (success) {
      modifiedCount++;
    } else {
      figma.notify(`Missing layer/content for node: ${node.name}`);
    }
  }

  if (modifiedCount === 0) {
    figma.closePlugin();
    return;
  }

  figma.notify(`Renamed ${modifiedCount} layers.`);
  saveHistory(template, casing);
};
