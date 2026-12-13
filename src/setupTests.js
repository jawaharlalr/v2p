import '@testing-library/jest-dom';

if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = () => null;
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
