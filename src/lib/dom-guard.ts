/**
 * One displaced element never takes a page down.
 *
 * React removes and inserts elements by the parent it put them in. When
 * something else on the page (a browser extension, the browser's own page
 * translation) has moved or replaced one, the browser throws "Failed to
 * execute 'removeChild' on 'Node': The node to be removed is not a child of
 * this node", and React answers by dropping everything up to the nearest
 * error page. For the hidden element Next keeps the page's metadata in, a
 * direct child of <body>, no error page of ours is near enough: the whole
 * window went blank on the next refresh (owner's report on /projects,
 * 2026-12-24).
 *
 * So the two calls do what the caller meant instead of throwing: the element
 * is taken out from wherever it is now, or the new one is put in as close to
 * the asked place as can be found. A call that would have worked is passed on
 * untouched. `onDisplaced` hears of the first one on each page load, naming
 * the elements and never their text, so what moved it can be found.
 */
export function installDomGuard(onDisplaced: (what: string) => void): void {
  const proto = Node.prototype;
  const { removeChild, insertBefore } = proto;
  let told = false;
  const tell = (call: string, node: Node, expected: Node) => {
    if (told) return;
    told = true;
    const now = node.parentNode ? describe(node.parentNode) : "nothing";
    onDisplaced(`${call}: ${describe(node)} expected in ${describe(expected)}, found in ${now}`);
  };

  proto.removeChild = function <T extends Node>(this: Node, child: T): T {
    // Not an element, or one that holds this parent: a wrong call, not a moved
    // element. The browser's own error is the right answer.
    if (!(child instanceof Node) || child.parentNode === this || child.contains(this))
      return removeChild.call(this, child) as T;
    tell("removeChild", child, this);
    if (child.parentNode) removeChild.call(child.parentNode, child);
    return child;
  };

  proto.insertBefore = function <T extends Node>(this: Node, node: T, before: Node | null): T {
    if (!(before instanceof Node) || before.parentNode === this)
      return insertBefore.call(this, node, before) as T;
    tell("insertBefore", before, this);
    // Wrapped in something still inside this parent: go before the wrapper.
    let place: Node | null = before;
    while (place && place.parentNode !== this) place = place.parentNode;
    return insertBefore.call(this, node, place) as T;
  };
}

/** `div#id.class`, never what is written in it. */
function describe(node: Node): string {
  if (!(node instanceof Element)) return node.nodeName.toLowerCase();
  const id = node.id ? `#${node.id}` : "";
  const cls = node.classList.length ? `.${Array.from(node.classList).slice(0, 3).join(".")}` : "";
  return `${node.localName}${id}${cls}${node.hasAttribute("hidden") ? "[hidden]" : ""}`;
}
