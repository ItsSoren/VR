import {Box3, BufferGeometry, Float32BufferAttribute, Vector2, Vector3} from 'three';

const epsilon = 1e-6;
const minimumAreaSquared = 1e-20;
const FRONT = 1;
const BACK = 2;
const SPANNING = FRONT | BACK;

function triangleNormal(a, b, c) {
  return new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
}

function readPolygons(geometry) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const index = geometry.getIndex();
  const polygons = [];
  if (!position) return polygons;
  for (let i = 0, count = index?.count ?? position.count; i + 2 < count; i += 3) {
    const vertices = [i, i + 1, i + 2].map(offset => {
      const vertex = index ? index.getX(offset) : offset;
      return {
        position: new Vector3().fromBufferAttribute(position, vertex),
        normal: normal ? new Vector3().fromBufferAttribute(normal, vertex) : null,
        uv: uv ? new Vector2().fromBufferAttribute(uv, vertex) : new Vector2()
      };
    });
    const [a, b, c] = vertices.map(vertex => vertex.position);
    const faceNormal = triangleNormal(a, b, c);
    const areaSquared = faceNormal.lengthSq();
    if (!Number.isFinite(areaSquared)) throw new TypeError('Invalid solid geometry positions');
    if (areaSquared <= minimumAreaSquared) continue;
    faceNormal.normalize();
    for (const vertex of vertices) vertex.normal ??= faceNormal;
    polygons.push({vertices, normal: faceNormal, offset: faceNormal.dot(a)});
  }
  return polygons;
}

function split(plane, polygon, coplanarFront, coplanarBack, front, back) {
  const {vertices} = polygon;
  let side = 0;
  for (const vertex of vertices) {
    const distance = plane.normal.dot(vertex.position) - plane.offset;
    if (distance > epsilon) side |= FRONT;
    else if (distance < -epsilon) side |= BACK;
    if (side === SPANNING) break;
  }
  if (side === 0) {
    (plane.normal.dot(polygon.normal) > 0 ? coplanarFront : coplanarBack).push(polygon);
  } else if (side === FRONT) {
    front.push(polygon);
  } else if (side === BACK) {
    back.push(polygon);
  } else {
    const distances = vertices.map(vertex => plane.normal.dot(vertex.position) - plane.offset);
    const sides = distances.map(distance => distance > epsilon ? FRONT : distance < -epsilon ? BACK : 0);
    const frontVertices = [];
    const backVertices = [];
    for (let i = 0; i < vertices.length; i++) {
      const j = (i + 1) % vertices.length;
      const a = vertices[i];
      const b = vertices[j];
      if (sides[i] !== BACK) frontVertices.push(a);
      if (sides[i] !== FRONT) backVertices.push(a);
      if ((sides[i] | sides[j]) === SPANNING) {
        const t = distances[i] / (distances[i] - distances[j]);
        const vertex = {
          position: a.position.clone().lerp(b.position, t),
          normal: a.normal.clone().lerp(b.normal, t),
          uv: a.uv.clone().lerp(b.uv, t)
        };
        frontVertices.push(vertex);
        backVertices.push(vertex);
      }
    }
    if (frontVertices.length >= 3) front.push({...polygon, vertices: frontVertices});
    if (backVertices.length >= 3) back.push({...polygon, vertices: backVertices});
  }
}

function walk(root, visit) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    visit(node);
    if (node.front) pending.push(node.front);
    if (node.back) pending.push(node.back);
  }
}

function invertPolygon(polygon) {
  return {
    vertices: polygon.vertices.slice().reverse().map(vertex => ({
      ...vertex, normal: vertex.normal.clone().negate()
    })),
    normal: polygon.normal.clone().negate(),
    offset: -polygon.offset
  };
}

class SolidTree {
  constructor(polygons, charge) {
    this.root = {polygons: []};
    this.charge = charge;
    this.add(polygons);
  }

  add(polygons) {
    const pending = [[this.root, polygons]];
    while (pending.length) {
      const [node, batch] = pending.pop();
      if (!batch.length) continue;
      this.charge(batch.length);
      node.plane ??= {normal: batch[0].normal, offset: batch[0].offset};
      const front = [];
      const back = [];
      for (const polygon of batch) split(node.plane, polygon, node.polygons, node.polygons, front, back);
      if (front.length) pending.push([node.front ??= {polygons: []}, front]);
      if (back.length) pending.push([node.back ??= {polygons: []}, back]);
    }
  }

  invert() {
    walk(this.root, node => {
      node.polygons = node.polygons.map(invertPolygon);
      if (node.plane) {
        node.plane.normal = node.plane.normal.clone().negate();
        node.plane.offset *= -1;
      }
      [node.front, node.back] = [node.back, node.front];
    });
  }

  clipAgainst(other) {
    walk(this.root, source => {
      const kept = [];
      const pending = [[other.root, source.polygons]];
      while (pending.length) {
        const [node, batch] = pending.pop();
        if (!batch.length) continue;
        if (!node?.plane) {
          for (const polygon of batch) kept.push(polygon);
          continue;
        }
        this.charge(batch.length);
        const front = [];
        const back = [];
        for (const polygon of batch) split(node.plane, polygon, front, back, front, back);
        if (front.length) pending.push([node.front, front]);
        if (back.length && node.back) pending.push([node.back, back]);
      }
      source.polygons = kept;
    });
  }

  polygons() {
    const polygons = [];
    walk(this.root, node => {
      for (const polygon of node.polygons) polygons.push(polygon);
    });
    return polygons;
  }
}

function writeGeometry(polygons) {
  const positions = [];
  const normals = [];
  const uvs = [];
  for (const {vertices} of polygons) {
    const first = vertices[0];
    for (let i = 1; i + 1 < vertices.length; i++) {
      const second = vertices[i];
      const third = vertices[i + 1];
      if (triangleNormal(first.position, second.position, third.position).lengthSq() <= minimumAreaSquared) continue;
      for (const {position, normal, uv} of [first, second, third]) {
        positions.push(position.x, position.y, position.z);
        normal.clone().normalize().toArray(normals, normals.length);
        uvs.push(uv.x, uv.y);
      }
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3))
    .setAttribute('uv', new Float32BufferAttribute(uvs, 2));
}

// Both inputs are outward-wound, closed triangle meshes in the same coordinate
// system. BSP clipping keeps each face's UV coordinates, including cut faces.
export function combineSolidGeometries(base, operand, operation) {
  if (operation !== 'union' && operation !== 'subtract') throw new TypeError('Invalid solid operation');
  const basePolygons = readPolygons(base);
  const operandPolygons = readPolygons(operand);
  const subtract = operation === 'subtract';
  if (!operandPolygons.length || (subtract && !basePolygons.length)) return writeGeometry(basePolygons);
  if (!basePolygons.length) return writeGeometry(operandPolygons);
  const baseBounds = new Box3().setFromBufferAttribute(base.getAttribute('position'));
  const operandBounds = new Box3().setFromBufferAttribute(operand.getAttribute('position'));
  if (!baseBounds.intersectsBox(operandBounds)) {
    return writeGeometry(subtract ? basePolygons : basePolygons.concat(operandPolygons));
  }

  // Highly tessellated or self-intersecting operands can otherwise monopolize
  // the editor's main thread. The caller can preserve the last valid result.
  let remaining = 20_000_000;
  const charge = count => {
    remaining -= count;
    if (remaining < 0) throw new RangeError('Solid boolean is too complex');
  };
  const a = new SolidTree(basePolygons, charge);
  const b = new SolidTree(operandPolygons, charge);
  if (subtract) a.invert();
  a.clipAgainst(b);
  b.clipAgainst(a);
  b.invert();
  b.clipAgainst(a);
  b.invert();
  a.add(b.polygons());
  if (subtract) a.invert();
  return writeGeometry(a.polygons());
}
