declare module "heic-decode" {
  type DecodedImage = { width: number; height: number; data: Uint8ClampedArray };
  function decode(options: { buffer: Buffer | Uint8Array }): Promise<DecodedImage>;
  namespace decode {
    function all(options: { buffer: Buffer | Uint8Array }): Promise<
      Array<{ width: number; height: number; decode(): Promise<DecodedImage> }> & { dispose(): void }
    >;
  }
  export default decode;
}
