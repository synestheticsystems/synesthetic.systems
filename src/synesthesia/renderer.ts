/// <reference types="@webgpu/types" />
import { SPECTRUM_BINS, type AudioFeatures } from '../audio/analyzer';
import { physicsShader, postShader, sceneShader, trailShader } from './shaders';
import {
  createThreadGraph,
  THREAD_EDGE_SEGMENTS,
  threadComputeShader,
  threadEdgeShader,
  threadNodeShader,
  type ThreadGraph,
} from './threads';
import type { SynesthesiaParams } from './types';

const PHYSICS_W = 384;
const PHYSICS_H = 216;
const SPEC_HISTORY = 256;
const UNIFORM_FLOATS = 40; // 10 vec4f = 160 bytes (includes 3D swim camera + thread motion styles)

const canvasOwners = new WeakMap<HTMLCanvasElement, SynesthesiaRenderer>();

export class SynesthesiaRenderer {
  readonly device: GPUDevice;
  readonly canvas: HTMLCanvasElement;
  private context: GPUCanvasContext;
  private format: GPUTextureFormat;
  private uniformBuffer: GPUBuffer;
  private spectrumBuffer: GPUBuffer;
  private sampler: GPUSampler;
  private specSampler: GPUSampler;

  private physicsPipeline: GPURenderPipeline;
  private scenePipeline: GPURenderPipeline;
  private trailPipeline: GPURenderPipeline;
  private bloomHPipeline: GPURenderPipeline;
  private bloomVPipeline: GPURenderPipeline;
  private compositePipeline: GPURenderPipeline;

  // Authentic 3D Luminous Threads WebGPU pipelines & geometry buffers
  private threadComputePipeline: GPUComputePipeline;
  private threadEdgePipeline: GPURenderPipeline;
  private threadNodePipeline: GPURenderPipeline;
  private threadGraph!: ThreadGraph;
  private threadBuffers: GPUBuffer[] = [];
  private threadComputeGroup!: GPUBindGroup;
  private threadEdgeGroup!: GPUBindGroup;
  private threadNodeGroup!: GPUBindGroup;

  private physicsTex: [GPUTexture, GPUTexture];
  private spectrogramTex: GPUTexture;
  private sceneTex!: GPUTexture;
  private trailTex!: [GPUTexture, GPUTexture];
  private bloomTex!: [GPUTexture, GPUTexture];

  private physicsGroups: [GPUBindGroup, GPUBindGroup];
  private sceneGroups!: [GPUBindGroup, GPUBindGroup];
  private trailGroups!: [GPUBindGroup, GPUBindGroup];
  private bloomHGroups!: [GPUBindGroup, GPUBindGroup];
  private bloomVGroup!: GPUBindGroup;
  private compositeGroups!: [GPUBindGroup, GPUBindGroup];

  private physicsIndex = 0;
  private trailIndex = 0;
  private specHead = 0;
  private width = 1;
  private height = 1;
  private disposed = false;

  // Persistent, non-returning 3D flight camera propelled & steered by sound
  private camPos: [number, number, number] = [0, 0, 0];
  private camYaw = 0;
  private camPitch = 0;
  private camRoll = 0;
  private forwardSpeed = 0;
  private stretchFactor = 0;

  private uniformData = new Float32Array(UNIFORM_FLOATS);
  private spectrumData = new Float32Array(SPECTRUM_BINS * 2);
  private specColBytes = new Uint8Array(SPECTRUM_BINS * 4);

  static async create(
    canvas: HTMLCanvasElement,
    isCancelled?: () => boolean,
  ): Promise<SynesthesiaRenderer | null> {
    if (!navigator.gpu) {
      if (!window.isSecureContext) {
        throw new Error(`HTTPS is required on LAN addresses for WebGPU (open https://${location.hostname}:5178/)`);
      }
      throw new Error('WebGPU is unavailable in this browser');
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      ?? await navigator.gpu.requestAdapter();
    if (isCancelled?.()) return null;
    if (!adapter) throw new Error('No WebGPU adapter found');
    const device = await adapter.requestDevice();
    if (isCancelled?.()) {
      device.destroy();
      return null;
    }
    try {
      device.pushErrorScope('validation');
      const renderer = new SynesthesiaRenderer(canvas, device);
      const error = await device.popErrorScope();
      if (isCancelled?.()) {
        renderer.destroy();
        return null;
      }
      if (error) throw new Error(error.message);
      return renderer;
    } catch (error) {
      device.destroy();
      throw error;
    }
  }

  private constructor(canvas: HTMLCanvasElement, device: GPUDevice) {
    this.canvas = canvas;
    this.device = device;
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('Unable to acquire WebGPU canvas context');
    this.context = context;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    canvasOwners.set(canvas, this);
    this.context.configure({ device, format: this.format, alphaMode: 'opaque' });

    this.uniformBuffer = device.createBuffer({
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.spectrumBuffer = device.createBuffer({
      size: SPECTRUM_BINS * 2 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.sampler = device.createSampler({
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });
    this.specSampler = device.createSampler({
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'clamp-to-edge',
    });

    const makePipeline = (code: string, fragmentEntry: string, targetFormat: GPUTextureFormat) => {
      const module = device.createShaderModule({ code });
      return device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vsFullscreen' },
        fragment: { module, entryPoint: fragmentEntry, targets: [{ format: targetFormat }] },
      });
    };

    this.physicsPipeline = makePipeline(physicsShader, 'fsPhysics', 'rgba16float');
    this.scenePipeline = makePipeline(sceneShader, 'fsScene', 'rgba16float');
    this.trailPipeline = makePipeline(trailShader, 'fsTrail', 'rgba16float');
    this.bloomHPipeline = makePipeline(postShader, 'fsBloomH', 'rgba16float');
    this.bloomVPipeline = makePipeline(postShader, 'fsBloomV', 'rgba16float');
    this.compositePipeline = makePipeline(postShader, 'fsComposite', this.format);

    // Authentic 3D Luminous Threads compute + additive HDR geometry pipelines
    this.threadComputePipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: threadComputeShader }), entryPoint: 'main' },
    });
    const additiveBlend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one' },
      alpha: { srcFactor: 'one', dstFactor: 'one' },
    };
    const makeThreadGeoPipeline = (code: string, topology: GPUPrimitiveTopology) => {
      const module = device.createShaderModule({ code });
      return device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex' },
        fragment: { module, entryPoint: 'fragment', targets: [{ format: 'rgba16float', blend: additiveBlend }] },
        primitive: { topology },
      });
    };
    this.threadEdgePipeline = makeThreadGeoPipeline(threadEdgeShader, 'triangle-strip');
    this.threadNodePipeline = makeThreadGeoPipeline(threadNodeShader, 'triangle-list');

    // Circular GPU waterfall spectrogram texture (256 frames x 64 log frequency bins)
    this.spectrogramTex = device.createTexture({
      size: [SPEC_HISTORY, SPECTRUM_BINS],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const zeroSpec = new Uint8Array(SPEC_HISTORY * SPECTRUM_BINS * 4);
    device.queue.writeTexture(
      { texture: this.spectrogramTex },
      zeroSpec,
      { bytesPerRow: SPEC_HISTORY * 4, rowsPerImage: SPECTRUM_BINS },
      [SPEC_HISTORY, SPECTRUM_BINS],
    );

    const makeFieldTex = () => device.createTexture({
      size: [PHYSICS_W, PHYSICS_H],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.physicsTex = [makeFieldTex(), makeFieldTex()];
    this.physicsGroups = [0, 1].map((readIdx) => device.createBindGroup({
      layout: this.physicsPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.spectrumBuffer } },
        { binding: 2, resource: this.physicsTex[readIdx].createView() },
        { binding: 3, resource: this.sampler },
      ],
    })) as [GPUBindGroup, GPUBindGroup];

    this.clearTextures([this.physicsTex[0], this.physicsTex[1]]);
    this.resize(Math.max(1, canvas.clientWidth || 1280), Math.max(1, canvas.clientHeight || 720), 1);
  }

  private clearTextures(textures: GPUTexture[]) {
    const encoder = this.device.createCommandEncoder();
    for (const tex of textures) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: tex.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0.3 },
          loadOp: 'clear',
          storeOp: 'store',
        }],
      });
      pass.end();
    }
    this.device.queue.submit([encoder.finish()]);
  }

  private rebuildThreadGraph() {
    this.threadBuffers.forEach(b => b.destroy());
    this.threadGraph = createThreadGraph(this.width, this.height, this.width < 700);

    const makeStorage = (data: Float32Array | Uint32Array) => {
      const buf = this.device.createBuffer({
        size: Math.max(16, data.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buf, 0, data);
      return buf;
    };

    const nodesBuf = makeStorage(this.threadGraph.nodes);
    const posBuf = this.device.createBuffer({
      size: Math.max(48, this.threadGraph.count * 48), // 3 vec4f per node
      usage: GPUBufferUsage.STORAGE,
    });
    const edgesBuf = makeStorage(this.threadGraph.edges);
    const clustersBuf = makeStorage(this.threadGraph.clusters);
    this.threadBuffers = [nodesBuf, posBuf, edgesBuf, clustersBuf];

    this.threadComputeGroup = this.device.createBindGroup({
      layout: this.threadComputePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.spectrumBuffer } },
        { binding: 2, resource: { buffer: nodesBuf } },
        { binding: 3, resource: { buffer: posBuf } },
        { binding: 4, resource: { buffer: clustersBuf } },
      ],
    });
    this.threadEdgeGroup = this.device.createBindGroup({
      layout: this.threadEdgePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 2, resource: { buffer: nodesBuf } },
        { binding: 3, resource: { buffer: posBuf } },
        { binding: 4, resource: { buffer: edgesBuf } },
      ],
    });
    this.threadNodeGroup = this.device.createBindGroup({
      layout: this.threadNodePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 2, resource: { buffer: nodesBuf } },
        { binding: 3, resource: { buffer: posBuf } },
      ],
    });
  }

  resize(width: number, height: number, ratio = 1) {
    if (this.disposed) return;
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    const pixelW = Math.max(1, Math.round(this.width * ratio));
    const pixelH = Math.max(1, Math.round(this.height * ratio));
    this.canvas.width = pixelW;
    this.canvas.height = pixelH;

    this.rebuildThreadGraph();

    this.sceneTex?.destroy();
    this.trailTex?.forEach(t => t.destroy());
    this.bloomTex?.forEach(t => t.destroy());

    const makeHdr = (w: number, h: number) => this.device.createTexture({
      size: [Math.max(1, w), Math.max(1, h)],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });

    this.sceneTex = makeHdr(pixelW, pixelH);
    this.trailTex = [makeHdr(pixelW, pixelH), makeHdr(pixelW, pixelH)];
    const bw = Math.max(1, Math.round(pixelW * 0.5));
    const bh = Math.max(1, Math.round(pixelH * 0.5));
    this.bloomTex = [makeHdr(bw, bh), makeHdr(bw, bh)];

    this.sceneGroups = [0, 1].map((fieldIdx) => this.device.createBindGroup({
      layout: this.scenePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.spectrumBuffer } },
        { binding: 2, resource: this.physicsTex[fieldIdx].createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: this.spectrogramTex.createView() },
        { binding: 5, resource: this.specSampler },
      ],
    })) as [GPUBindGroup, GPUBindGroup];

    this.trailGroups = [0, 1].map((prevIdx) => this.device.createBindGroup({
      layout: this.trailPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 2, resource: this.sceneTex.createView() },
        { binding: 3, resource: this.trailTex[prevIdx].createView() },
        { binding: 4, resource: this.sampler },
      ],
    })) as [GPUBindGroup, GPUBindGroup];

    this.bloomHGroups = [0, 1].map((trailIdx) => this.device.createBindGroup({
      layout: this.bloomHPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 2, resource: this.trailTex[trailIdx].createView() },
        { binding: 4, resource: this.sampler },
      ],
    })) as [GPUBindGroup, GPUBindGroup];

    this.bloomVGroup = this.device.createBindGroup({
      layout: this.bloomVPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 2, resource: this.bloomTex[0].createView() },
        { binding: 4, resource: this.sampler },
      ],
    });

    this.compositeGroups = [0, 1].map((trailIdx) => this.device.createBindGroup({
      layout: this.compositePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 2, resource: this.trailTex[trailIdx].createView() },
        { binding: 3, resource: this.bloomTex[1].createView() },
        { binding: 4, resource: this.sampler },
      ],
    })) as [GPUBindGroup, GPUBindGroup];

    this.clearTextures([this.sceneTex, this.trailTex[0], this.trailTex[1], this.bloomTex[0], this.bloomTex[1]]);
  }

  render(
    time: number,
    dt: number,
    audio: AudioFeatures,
    params: SynesthesiaParams,
    stateCode: number,
    reducedMotion: boolean,
  ) {
    if (this.disposed) return;

    this.specHead = (this.specHead + 1) % SPEC_HISTORY;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const o = i * 4;
      this.specColBytes[o] = Math.min(255, Math.round(audio.rawBins[i] * 255));
      this.specColBytes[o + 1] = Math.min(255, Math.round(audio.bins[i] * 255));
      this.specColBytes[o + 2] = Math.min(255, Math.round(audio.echoLevel * audio.bins[i] * 255));
      this.specColBytes[o + 3] = 255;
    }
    this.device.queue.writeTexture(
      { texture: this.spectrogramTex, origin: [this.specHead, 0, 0] },
      this.specColBytes,
      { bytesPerRow: 4, rowsPerImage: SPECTRUM_BINS },
      [1, SPECTRUM_BINS],
    );

    // Advance non-returning 3D swim camera strictly gated by params.threadSwim (0% = parked in place)
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const energy = Math.max(audio.rms, audio.liveLevel);
    const motionScale = reducedMotion ? 0.15 : 1.0;
    const swimWeight = Math.max(0, Math.min(1, params.threadSwim));

    const targetSpeed = swimWeight > 0.002 && energy > 0.014
      ? (0.14 + energy * 0.72 + audio.transient * 0.42) * swimWeight * motionScale
      : 0;
    const speedRate = targetSpeed > this.forwardSpeed ? 5.5 : 1.8;
    this.forwardSpeed += (targetSpeed - this.forwardSpeed) * (1 - Math.exp(-safeDt * speedRate));

    // Cumulative swim heading steers gently with vocal pitch/centroid when Swim-Through > 0%
    const turnPower = Math.min(1, energy * 2.0) * swimWeight * motionScale;
    this.camYaw += (audio.pitchNorm - 0.38) * 0.56 * turnPower * safeDt;
    this.camPitch = Math.max(-0.55, Math.min(0.55, this.camPitch + (audio.centroid - 0.44) * 0.38 * turnPower * safeDt));
    this.camRoll += (audio.bass - audio.highMid) * 0.24 * turnPower * safeDt;

    // Gentle forward + curved lateral swim glide (threads part around the fovea in the shader)
    const cosP = Math.cos(this.camPitch);
    const moveX = Math.sin(this.camYaw) * 0.65 * cosP;
    const moveY = -Math.sin(this.camPitch) * 0.55;
    const moveZ = Math.cos(this.camYaw) * 0.76 * cosP;
    const step = this.forwardSpeed * Math.min(this.width, this.height) * 0.52 * safeDt;
    this.camPos[0] += moveX * step;
    this.camPos[1] += moveY * step;
    this.camPos[2] += moveZ * step;

    const targetStretch = Math.min(1.4, energy * 1.1 + audio.transient * 0.65);
    this.stretchFactor += (targetStretch - this.stretchFactor) * (1 - Math.exp(-safeDt * 6.5));

    const u = this.uniformData;
    u[0] = this.width;
    u[1] = this.height;
    u[2] = time;
    u[3] = safeDt;

    u[4] = audio.rms;
    u[5] = audio.sub;
    u[6] = audio.bass;
    u[7] = audio.lowMid;

    u[8] = audio.highMid;
    u[9] = audio.high;
    u[10] = audio.centroid;
    u[11] = audio.flatness;

    u[12] = audio.transient;
    u[13] = audio.pitchNorm;
    u[14] = audio.liveLevel;
    u[15] = audio.echoLevel;

    u[16] = params.caustics;
    u[17] = params.threads;
    u[18] = 0;
    u[19] = 0;

    u[20] = params.trailDecaySec;
    u[21] = params.prismSpread;
    u[22] = 1.25;
    u[23] = audio.phase;

    u[24] = (this.specHead + 0.5) / SPEC_HISTORY;
    u[25] = params.spectrogram;
    u[26] = stateCode;
    u[27] = reducedMotion ? 1 : 0;

    u[28] = this.camPos[0];
    u[29] = this.camPos[1];
    u[30] = this.camPos[2];
    u[31] = this.forwardSpeed;

    u[32] = this.camYaw;
    u[33] = this.camPitch;
    u[34] = this.camRoll;
    u[35] = this.stretchFactor;

    u[36] = params.threadDance;
    u[37] = params.threadBreath;
    u[38] = params.threadSwim;
    u[39] = 0;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);
    this.spectrumData.set(audio.bins, 0);
    this.spectrumData.set(audio.rawBins, SPECTRUM_BINS);
    this.device.queue.writeBuffer(this.spectrumBuffer, 0, this.spectrumData);

    const encoder = this.device.createCommandEncoder();
    const runPass = (view: GPUTextureView, pipeline: GPURenderPipeline, group: GPUBindGroup) => {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view,
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    };

    // 1. Update 4-edge acoustic wave field with 2 phase-matched sub-steps per frame (v_wave ~= 0.304 h/s)
    let writePhysics = this.physicsIndex;
    for (let stepIdx = 0; stepIdx < 2; stepIdx++) {
      const readPhysics = this.physicsIndex;
      writePhysics = 1 - readPhysics;
      runPass(this.physicsTex[writePhysics].createView(), this.physicsPipeline, this.physicsGroups[readPhysics]);
      this.physicsIndex = writePhysics;
    }

    // 2. Compute breathing 3D Luminous Threads node positions (only when slider > 0)
    const drawThreads = params.threads > 0.001 && this.threadGraph.edgeCount > 0;
    if (drawThreads) {
      const compute = encoder.beginComputePass();
      compute.setPipeline(this.threadComputePipeline);
      compute.setBindGroup(0, this.threadComputeGroup);
      compute.dispatchWorkgroups(Math.ceil(this.threadGraph.count / 64));
      compute.end();
    }

    // 3. Render Acoustic Caustics, Banded Spectrogram & 4-Edge Rim into sceneTex,
    //    then additively composite the breathing 3D Luminous Threads geometry right on top
    const scenePass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.sceneTex.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    scenePass.setPipeline(this.scenePipeline);
    scenePass.setBindGroup(0, this.sceneGroups[writePhysics]);
    scenePass.draw(3);
    if (drawThreads) {
      scenePass.setPipeline(this.threadEdgePipeline);
      scenePass.setBindGroup(0, this.threadEdgeGroup);
      scenePass.draw((THREAD_EDGE_SEGMENTS + 1) * 2, this.threadGraph.edgeCount);
      scenePass.setPipeline(this.threadNodePipeline);
      scenePass.setBindGroup(0, this.threadNodeGroup);
      scenePass.draw(6, this.threadGraph.count);
    }
    scenePass.end();

    // 4. Temporal trails, separable HDR bloom, and final optical composite
    const readTrail = this.trailIndex;
    const writeTrail = 1 - readTrail;
    runPass(this.trailTex[writeTrail].createView(), this.trailPipeline, this.trailGroups[readTrail]);
    this.trailIndex = writeTrail;

    runPass(this.bloomTex[0].createView(), this.bloomHPipeline, this.bloomHGroups[writeTrail]);
    runPass(this.bloomTex[1].createView(), this.bloomVPipeline, this.bloomVGroup);
    runPass(this.context.getCurrentTexture().createView(), this.compositePipeline, this.compositeGroups[writeTrail]);

    this.device.queue.submit([encoder.finish()]);
  }

  destroy() {
    this.disposed = true;
    this.threadBuffers.forEach(b => b.destroy());
    this.physicsTex.forEach(t => t.destroy());
    this.spectrogramTex.destroy();
    this.sceneTex?.destroy();
    this.trailTex?.forEach(t => t.destroy());
    this.bloomTex?.forEach(t => t.destroy());
    this.uniformBuffer.destroy();
    this.spectrumBuffer.destroy();
    if (canvasOwners.get(this.canvas) === this) {
      canvasOwners.delete(this.canvas);
      this.context.unconfigure();
    }
    this.device.destroy();
  }
}
