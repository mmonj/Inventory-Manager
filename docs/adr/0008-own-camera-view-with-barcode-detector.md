# Our own camera view with barcode-detector, instead of html5-qrcode

Field reps scan on both iPhones and Android phones, and html5-qrcode was slow to pick up a barcode. Two things in its design hold it back, and neither can be configured away. It shrinks every camera frame to the size of the on-screen preview before decoding, so a higher camera resolution doesn't help much. And when the browser has a `BarcodeDetector`, it only uses it for every other decode, with its older bundled decoder taking the rest. So we replace it with our own camera view, which decodes only the scan area (the box in the middle of the picture) at full camera resolution using the `barcode-detector` package (ZXing C++ compiled to WebAssembly).

We always use the package's decoder, even in browsers that have their own `BarcodeDetector`, so scanning behaves the same on every phone. We serve its `.wasm` file ourselves and load it when the scanner page opens, because signal in stores is unreliable.

## Considered Options

- **Keep html5-qrcode and polyfill `BarcodeDetector`**: the smallest change, but frames are still shrunk and half the decodes still go to the old decoder.
- **Use the browser's own `BarcodeDetector` where it exists**: saves a download on those phones, but which barcodes scan, and how fast, would then depend on the phone.
- **Load the `.wasm` from the package's default CDN**: nothing to host, but scanning would depend on a third party being reachable.

## Consequences

- Starting and stopping the camera, permission errors, zoom, and recovering after the phone was locked are now our code to maintain.
- The decoder returns a UPC as 13 digits with an extra leading zero. Our barcode reader module strips it, so the rest of the app only ever sees 12-digit UPCs.
- The `.wasm` file has to match the installed package version, so a test compares them. Upgrading the package means replacing the file too.
- The first visit downloads about 415 KB (gzipped) more, which the browser then caches.
