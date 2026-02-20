figma.showUI(__html__, { width: 320, height: 160 });

function toPascalCase(str: string): string {
  // Convert camelCase to words first using regex
  const spaced = str.replace(/([a-z])([A-Z])/g, "$1 $2");
  // Match only alphanumeric sequences as words
  const words = spaced.match(/[a-zA-Z0-9]+/g) || [];
  return words.map(word => {
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).join('');
}

figma.ui.onmessage = (msg: { type: string, template?: string }) => {
  if (msg.type === 'rename-layers') {
    const template = msg.template;
    if (!template) {
      figma.notify("Please enter a template.");
      return;
    }

    const selection = figma.currentPage.selection;
    if (selection.length === 0) {
      figma.notify("Please select at least one layer.");
      return;
    }

    // Extract all required layer names from the template
    const regex = /\{([^}]+)\}\.(content|layer)/g;
    let match;
    const requiredLayers = new Set<string>();
    while ((match = regex.exec(template)) !== null) {
      requiredLayers.add(match[1]);
    }

    let modifiedCount = 0;

    for (const node of selection) {
      // We can only search for children in nodes that contain children (like FRAMES, GROUPS)
      if (!('findAll' in node)) {
        continue;
      }

      // Map to keep track of descendant nodes
      const descendantsMap = new Map<string, SceneNode>();
      const descendants = node.findAll(n => requiredLayers.has(n.name));
      for (const d of descendants) {
        if (!descendantsMap.has(d.name)) {
          descendantsMap.set(d.name, d);
        }
      }

      let allFound = true;
      const newName = template.replace(/\{([^}]+)\}\.(content|layer)/g, (fullMatch, layerName, prop) => {
        const childNode = descendantsMap.get(layerName);
        if (!childNode) {
          allFound = false;
          return fullMatch;
        }

        if (prop === 'layer') {
          return childNode.name;
        } else if (prop === 'content') {
          if (childNode.type === 'TEXT') {
            return toPascalCase((childNode as TextNode).characters);
          } else {
            allFound = false;
            return fullMatch;
          }
        }
        return fullMatch;
      });

      if (allFound) {
        node.name = newName;
        modifiedCount++;
      } else {
        figma.notify(`Missing layer/content for node: ${node.name}`);
      }
    }

    if (modifiedCount > 0) {
      figma.notify(`Renamed ${modifiedCount} layers.`);
    }
  }

  // Close plugin on Cancel or after a successful rename
  if (msg.type === 'cancel' || msg.type === 'rename-layers') {
    figma.closePlugin();
  }
};
