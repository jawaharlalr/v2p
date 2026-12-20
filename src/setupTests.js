import '@testing-library/jest-dom';

if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = () => null;
}

if (typeof Blob !== 'undefined' && typeof Blob.prototype.arrayBuffer !== 'function') {
  Blob.prototype.arrayBuffer = function arrayBuffer() {
    const implSym = Object.getOwnPropertySymbols(this).find((s) => this[s]?._buffer);
    if (implSym) {
      const buf = this[implSym]._buffer;
      return Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    }
    return Promise.resolve(new ArrayBuffer(0));
  };
}

jest.mock('three', () => {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
  }
  class Color {
    constructor(c) {
      this.value = c;
    }
    copy(other) {
      this.value = other?.value;
      return this;
    }
  }
  return {
    Vector3,
    Color,
    DoubleSide: 2,
  };
});
