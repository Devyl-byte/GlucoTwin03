// Run from frontend/dashboard with its Vite dev server listening at the supplied origin.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173');
const browser = await chromium.launch({
  ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  await page.route('**/portrait-render', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.goto(new URL('/portrait-render', origin).href);
  const image = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const { scene: model } = await new GLTFLoader().loadAsync('/models/glucotwin_anatomy.glb');
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-.47, .47, .67, -.67, .1, 12);
    camera.position.set(1.05, 1.21, 3.8);
    camera.lookAt(0, 1.16, 0);
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(540, 770);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    scene.add(model, new T.HemisphereLight(0xfff9ee, 0x668b96, .93));
    for (const [x, y, z, color, intensity] of [[-3, 4, 4, 0xffebdc, 2.45], [3, 2, -2, 0xaddde2, 1.65]]) {
      const light = new T.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }
    const skin = model.getObjectByName('body_shell');
    const { createAtlasSurface, shadeAtlasFolds } = await import('/src/anatomy/atlasSurface.ts');
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      shadeAtlasFolds(mesh.geometry);
      mesh.material.vertexColors = mesh.geometry.hasAttribute('color');
    });
    model.getObjectByName('muscle').visible = false;
    const surface = createAtlasSurface();
    surface.setLayer('cutaway');
    skin.add(new T.Mesh(skin.geometry, surface.material));
    skin.renderOrder = 3;
    skin.material.transparent = true;
    skin.material.opacity = .12;
    skin.material.depthWrite = false;
    const skeleton = model.getObjectByName('bone_landmarks');
    skeleton.material.opacity = .68;
    skeleton.material.depthWrite = false;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/webp', .94);
  });
  await writeFile(new URL('../public/images/twin-portrait.webp', import.meta.url), Buffer.from(image.split(',')[1], 'base64'));
} finally {
  await browser.close();
}
