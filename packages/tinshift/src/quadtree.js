/**
 * @module tinshift/quadtree
 *
 * Point-query quadtree for axis-aligned rectangles.
 *
 * Port of PROJ `src/quadtree.hpp` (itself derived from the GDAL/Shapelib
 * quadtree). Copyright (c) 1999-2008 Frank Warmerdam, (c) 2008-2020
 * Even Rouault, MIT licence: see LICENSE-PROJ in this package.
 *
 * Differences from the C++ original (behaviour is identical):
 * - Feature bounds are kept in a shared Float64Array, so items are just ids.
 * - `search()` writes into a caller-supplied array to avoid allocation.
 */

/**
 * If the following is 0.5, nodes will be split in half. If it is 0.6 then
 * each sub node will contain 60% of the parent node, with 20% representing
 * overlap. This helps stop small objects on a boundary from moving too far
 * up the tree.
 */
export const DEFAULT_SPLIT_RATIO = 0.55;

/**
 * @typedef {Object} Rect
 * @property {number} minx
 * @property {number} miny
 * @property {number} maxx
 * @property {number} maxy
 */

/**
 * @param {Rect} a
 * @param {Rect} b
 * @return {boolean} Whether a is contained by b.
 */
function isContainedBy(a, b) {
  return a.minx >= b.minx && a.maxx <= b.maxx && a.miny >= b.miny && a.maxy <= b.maxy;
}

/**
 * @param {Rect} a
 * @param {Rect} b
 * @return {boolean} Whether a and b differ.
 */
function rectDiffers(a, b) {
  return a.minx !== b.minx || a.miny !== b.miny || a.maxx !== b.maxx || a.maxy !== b.maxy;
}

class Node {
  /** @param {Rect} rect Area covered by this node. */
  constructor(rect) {
    /** @type {Rect} */
    this.rect = rect;
    /** @type {Array<number>} Feature ids stored at this node. */
    this.features = [];
    /** @type {Array<Node>} */
    this.subnodes = [];
  }
}

export class QuadTree {
  /**
   * @param {Rect} globalBounds Bounds of all objects to be inserted.
   * @param {number} capacity Expected number of features (sizes the bounds store).
   */
  constructor(globalBounds, capacity = 16) {
    /** @private */
    this.root_ = new Node({ ...globalBounds });
    /** @private */
    this.bucketCapacity_ = 8;
    /** @private */
    this.splitRatio_ = DEFAULT_SPLIT_RATIO;
    /**
     * Feature bounds: [minx, miny, maxx, maxy] per feature id.
     * @private
     * @type {Float64Array}
     */
    this.bounds_ = new Float64Array(Math.max(1, capacity) * 4);
    /**
     * Flattened copy of the tree, built on first query.
     * @private
     * @type {Object|null}
     */
    this.flat_ = null;
  }

  /**
   * Add a feature (an integer id) with the given bounds.
   * @param {number} id
   * @param {Rect} featureBounds
   */
  insert(id, featureBounds) {
    if ((id + 1) * 4 > this.bounds_.length) {
      const grown = new Float64Array(Math.max((id + 1) * 4, this.bounds_.length * 2));
      grown.set(this.bounds_);
      this.bounds_ = grown;
    }
    const o = id * 4;
    this.bounds_[o] = featureBounds.minx;
    this.bounds_[o + 1] = featureBounds.miny;
    this.bounds_[o + 2] = featureBounds.maxx;
    this.bounds_[o + 3] = featureBounds.maxy;
    this.insert_(this.root_, id, featureBounds);
    this.flat_ = null;
  }

  /**
   * Get all features whose bounds contain (x, y), in the same order as PROJ.
   * @param {number} x
   * @param {number} y
   * @param {Array<number>} [out] Array to fill (it is cleared first).
   * @return {Array<number>} Feature ids.
   */
  search(x, y, out = []) {
    out.length = 0;
    const f = this.flat_ || this.flatten_();
    const { rect, featStart, feats, child } = f;
    const b = this.bounds_;
    const stack = f.stack;
    let sp = 0;
    stack[sp++] = 0;
    while (sp > 0) {
      const n = stack[--sp];
      const r = n * 4;
      if (!(rect[r] <= x && rect[r + 2] >= x && rect[r + 1] <= y && rect[r + 3] >= y)) continue;
      for (let k = featStart[n], end = featStart[n + 1]; k < end; ++k) {
        const id = feats[k];
        const o = id * 4;
        if (b[o] <= x && b[o + 2] >= x && b[o + 1] <= y && b[o + 3] >= y) out.push(id);
      }
      const c = child[n];
      if (c >= 0) {
        // Push in reverse so subnodes are visited in order (pre-order DFS,
        // like the recursive original).
        stack[sp++] = c + 3;
        stack[sp++] = c + 2;
        stack[sp++] = c + 1;
        stack[sp++] = c;
      }
    }
    return out;
  }

  /**
   * Visit features in increasing order of the distance from (x, y) to their
   * bounding box, until that distance exceeds the bound returned by the
   * visitor. Used for nearest-triangle searches.
   *
   * @param {number} x
   * @param {number} y
   * @param {function(number, number): number} visit Called with
   *     (featureId, squaredBoxDistance); returns the current squared search
   *     radius (Infinity to keep going).
   */
  visitByDistance(x, y, visit) {
    const f = this.flat_ || this.flatten_();
    const { rect, featStart, feats, child } = f;
    const b = this.bounds_;
    // Binary min-heap of nodes keyed by squared distance to node rect.
    const heapKey = f.heapKey;
    const heapNode = f.heapNode;
    let size = 0;
    const push = (/** @type {number} */ key, /** @type {number} */ node) => {
      let i = size++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapKey[p] <= key) break;
        heapKey[i] = heapKey[p];
        heapNode[i] = heapNode[p];
        i = p;
      }
      heapKey[i] = key;
      heapNode[i] = node;
    };
    const pop = () => {
      const top = heapNode[0];
      const key = heapKey[--size];
      const node = heapNode[size];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && heapKey[c + 1] < heapKey[c]) c++;
        if (heapKey[c] >= key) break;
        heapKey[i] = heapKey[c];
        heapNode[i] = heapNode[c];
        i = c;
      }
      heapKey[i] = key;
      heapNode[i] = node;
      return top;
    };
    const boxDist2 = (/** @type {Float64Array} */ a, /** @type {number} */ o) => {
      const dx = x < a[o] ? a[o] - x : x > a[o + 2] ? x - a[o + 2] : 0;
      const dy = y < a[o + 1] ? a[o + 1] - y : y > a[o + 3] ? y - a[o + 3] : 0;
      return dx * dx + dy * dy;
    };

    let radius2 = Infinity;
    push(boxDist2(rect, 0), 0);
    while (size > 0) {
      const key = heapKey[0];
      // Small relative slack: box distances and exact distances are
      // computed differently, so never prune on rounding noise.
      if (key > radius2 * (1 + 1e-9)) break;
      const n = pop();
      for (let k = featStart[n], end = featStart[n + 1]; k < end; ++k) {
        const id = feats[k];
        const d = boxDist2(b, id * 4);
        if (d <= radius2 * (1 + 1e-9)) radius2 = visit(id, d);
      }
      const c = child[n];
      if (c >= 0) {
        for (let s = c; s < c + 4; ++s) push(boxDist2(rect, s * 4), s);
      }
    }
  }

  /**
   * Convert the node tree to flat typed arrays for fast traversal. Done
   * lazily on first query, and again after further inserts.
   * @private
   */
  flatten_() {
    /** @type {Array<Node>} */
    const nodes = [this.root_];
    /** @type {Array<number>} */
    const childIdx = [];
    // Breadth-first numbering; the 4 subnodes of a node get consecutive ids.
    for (let i = 0; i < nodes.length; ++i) {
      const n = nodes[i];
      if (n.subnodes.length) {
        childIdx[i] = nodes.length;
        nodes.push(...n.subnodes);
      } else {
        childIdx[i] = -1;
      }
    }
    const nn = nodes.length;
    const rect = new Float64Array(nn * 4);
    const featStart = new Uint32Array(nn + 1);
    let total = 0;
    nodes.forEach((n, i) => {
      rect.set([n.rect.minx, n.rect.miny, n.rect.maxx, n.rect.maxy], i * 4);
      featStart[i] = total;
      total += n.features.length;
    });
    featStart[nn] = total;
    const feats = new Uint32Array(total);
    nodes.forEach((n, i) => feats.set(n.features, featStart[i]));
    this.flat_ = {
      rect,
      featStart,
      feats,
      child: Int32Array.from(childIdx),
      // DFS stack depth is bounded by 3 * depth + 1 < 4 * nodes.
      stack: new Int32Array(nn * 4 + 4),
      heapKey: new Float64Array(nn),
      heapNode: new Int32Array(nn),
    };
    return this.flat_;
  }

  /**
   * @private
   * @param {Rect} r
   * @return {[Rect, Rect]}
   */
  splitBounds_(r) {
    const out1 = { ...r };
    const out2 = { ...r };
    if (r.maxx - r.minx > r.maxy - r.miny) {
      // Split in X direction.
      const range = r.maxx - r.minx;
      out1.maxx = r.minx + range * this.splitRatio_;
      out2.minx = r.maxx - range * this.splitRatio_;
    } else {
      // Otherwise split in Y direction.
      const range = r.maxy - r.miny;
      out1.maxy = r.miny + range * this.splitRatio_;
      out2.miny = r.maxy - range * this.splitRatio_;
    }
    return [out1, out2];
  }

  /**
   * @private
   * @param {number} id
   * @return {Rect}
   */
  boundsOf_(id) {
    const b = this.bounds_;
    const o = id * 4;
    return { minx: b[o], miny: b[o + 1], maxx: b[o + 2], maxy: b[o + 3] };
  }

  /**
   * @private
   * @param {Node} node
   * @param {number} id
   * @param {Rect} fb
   */
  insert_(node, id, fb) {
    if (node.subnodes.length === 0) {
      // If we have reached the max bucket capacity, try to insert in a
      // subnode if possible.
      if (node.features.length >= this.bucketCapacity_) {
        const [half1, half2] = this.splitBounds_(node.rect);
        const [quad1, quad2] = this.splitBounds_(half1);
        const [quad3, quad4] = this.splitBounds_(half2);

        if (
          rectDiffers(node.rect, quad1) &&
          rectDiffers(node.rect, quad2) &&
          rectDiffers(node.rect, quad3) &&
          rectDiffers(node.rect, quad4) &&
          (isContainedBy(fb, quad1) ||
            isContainedBy(fb, quad2) ||
            isContainedBy(fb, quad3) ||
            isContainedBy(fb, quad4))
        ) {
          node.subnodes = [new Node(quad1), new Node(quad2), new Node(quad3), new Node(quad4)];
          const features = node.features;
          node.features = [];
          for (const fid of features) {
            this.insert_(node, fid, this.boundsOf_(fid));
          }
          // Recurse back on this node now that it has subnodes.
          this.insert_(node, id, fb);
          return;
        }
      }
    } else {
      // If we have sub nodes, then consider whether this object will fit
      // in them.
      for (const subnode of node.subnodes) {
        if (isContainedBy(fb, subnode.rect)) {
          this.insert_(subnode, id, fb);
          return;
        }
      }
    }
    // If none of that worked, just add it to this node's list.
    node.features.push(id);
  }
}
