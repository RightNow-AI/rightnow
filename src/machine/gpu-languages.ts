/**
 * The languages `rightnow gpu-test` tries on this machine's own accelerator, as data. A new language is a new row: how it
 * is found, its small source, the words that build it and the words that start it. No name of a maker or a chip decides
 * anything. Each row stands on the public pages it names in `docs`, and on nothing else.
 *
 * Every program computes y = 2x + 1 for x = 0 to 4095 and prints lines that gpu-test.ts reads:
 *   rightnow 1            it runs
 *   absent NAME           this Python does not have that part of the framework
 *   version TEXT          of the framework or the driver, when no command of the row says it
 *   device KIND NAME      as the driver or the framework names the device it computes on: gpu, accelerator, cpu or
 *                         other, or `device none`
 *   building, built       around a kernel that is built while the program runs
 *   y NUMBER              one line for each answer. gpu-test.ts compares them, never the program itself
 */
export const ANSWERS = 4096;

export interface Tool {
  /** Its program names, looked for on PATH first. */
  names: readonly string[];
  /** Then in these folders. $NAME is the folder that environment variable holds. */
  folders?: readonly string[];
  /** What it can do lies in packages of its own, so another program of the same name says nothing about them. */
  packages?: true;
}

export interface Row {
  /** What --only takes, and what the answer calls it. */
  id: string;
  language: string;
  docs: readonly string[];
  /** The systems it is tried on, as process.platform names them. */
  on: readonly string[];
  /** All of them have to be here. In the words below {0} is the first one's path. */
  tools: readonly Tool[];
  /** A header it needs. {root} is the first of these folders that has it. */
  header?: { file: string; roots: readonly string[] };
  files: Readonly<Record<string, string>>;
  version?: readonly string[];
  /** One command after the other, in the test's own folder. {out} is the program they make. */
  build: readonly (readonly string[])[];
  start: readonly string[];
  /** The environment variables that choose the GPU for it. One without them takes the first GPU, whatever this shell chose. */
  picks: readonly string[];
  /** The libraries its programs need are beside its compiler (../lib), as its maker's setup script would say. */
  libs?: true;
  /** It runs an operation that the framework brings along. No kernel is built, and the answer says so. */
  readyMade?: true;
}

const PC = ["linux", "win32"], ALL = ["linux", "win32", "darwin"];
const CC: Tool = { names: ["cc", "gcc", "clang"] };
const PYTHON: Tool = { names: ["python3", "python"], folders: ["$VIRTUAL_ENV/bin", "$CONDA_PREFIX/bin"], packages: true };
/** What a person sets so that programs see some GPUs alone, by the maker whose programs read it. */
export const NVIDIA_PICKS = ["CUDA_VISIBLE_DEVICES"], AMD_PICKS = ["HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES", "CUDA_VISIBLE_DEVICES"];

/** One C++ source for the two runtimes that share it word for word but for their prefix. */
const runtimeSource = (api: "cuda" | "hip", header: string, properties: string): string => String.raw`#include <cstdio>
#include <${header}>

__global__ void line(const float* x, float* y, int n) {
  int i = blockIdx.x * blockDim.x + threadIdx.x;
  if (i < n) y[i] = 2.0f * x[i] + 1.0f;
}

#define OK(call) do { API(Error_t) e = (call); if (e != API(Success)) { std::fprintf(stderr, "error: %s\n", API(GetErrorString)(e)); return 1; } } while (0)

int main() {
  const int n = 4096;
  static float x[n], y[n];
  int devices = 0;
  std::setbuf(stdout, nullptr);
  std::puts("rightnow 1");
  API(Error_t) counted = API(GetDeviceCount)(&devices);
  if (counted == API(ErrorNoDevice) || (counted == API(Success) && devices == 0)) { std::puts("device none"); return 0; }
  OK(counted);
  ${properties} chip;
  OK(API(GetDeviceProperties)(&chip, 0));
  std::printf("device gpu %s\n", chip.name);
  for (int i = 0; i < n; i++) x[i] = (float)i;
  float *a = nullptr, *b = nullptr;
  OK(API(Malloc)((void**)&a, sizeof x));
  OK(API(Malloc)((void**)&b, sizeof y));
  OK(API(Memcpy)(a, x, sizeof x, API(MemcpyHostToDevice)));
  line<<<n / 256, 256>>>(a, b, n);
  OK(API(GetLastError)());
  OK(API(Memcpy)(y, b, sizeof y, API(MemcpyDeviceToHost)));
  for (int i = 0; i < n; i++) std::printf("y %.9g\n", y[i]);
  return 0;
}
`.replace(/API\((\w+)\)/g, `${api}$1`);

const METAL = String.raw`#import <Foundation/Foundation.h>
#import <Metal/Metal.h>

static int failed(NSError* error) {
  fprintf(stderr, "error: %s\n", error ? error.localizedDescription.UTF8String : "no reason given");
  return 1;
}

int main(void) {
  @autoreleasepool {
    const NSUInteger n = 4096;
    NSError* error = nil;
    setbuf(stdout, NULL);
    puts("rightnow 1");
    id<MTLDevice> chip = MTLCreateSystemDefaultDevice();
    if (!chip) { puts("device none"); return 0; }
    printf("device gpu %s\n", chip.name.UTF8String);
    puts("building");
    NSString* source = @"kernel void line(device const float* x [[buffer(0)]], device float* y [[buffer(1)]],"
      " uint i [[thread_position_in_grid]]) { y[i] = 2.0f * x[i] + 1.0f; }";
    id<MTLLibrary> library = [chip newLibraryWithSource:source options:nil error:&error];
    if (!library) return failed(error);
    id<MTLComputePipelineState> line = [chip newComputePipelineStateWithFunction:[library newFunctionWithName:@"line"] error:&error];
    if (!line) return failed(error);
    puts("built");
    id<MTLBuffer> a = [chip newBufferWithLength:n * sizeof(float) options:MTLResourceStorageModeShared];
    id<MTLBuffer> b = [chip newBufferWithLength:n * sizeof(float) options:MTLResourceStorageModeShared];
    float *x = a.contents, *y = b.contents;
    for (NSUInteger i = 0; i < n; i++) x[i] = (float)i;
    id<MTLCommandBuffer> commands = [[chip newCommandQueue] commandBuffer];
    id<MTLComputeCommandEncoder> encoder = [commands computeCommandEncoder];
    [encoder setComputePipelineState:line];
    [encoder setBuffer:a offset:0 atIndex:0];
    [encoder setBuffer:b offset:0 atIndex:1];
    [encoder dispatchThreadgroups:MTLSizeMake(n / 32, 1, 1) threadsPerThreadgroup:MTLSizeMake(32, 1, 1)];
    [encoder endEncoding];
    [commands commit];
    [commands waitUntilCompleted];
    if (commands.status != MTLCommandBufferStatusCompleted) return failed(commands.error);
    for (NSUInteger i = 0; i < n; i++) printf("y %.9g\n", y[i]);
  }
  return 0;
}
`;

const SYCL = String.raw`#include <cstdio>
#include <vector>
#include <sycl/sycl.hpp>

static bool accelerates(const sycl::device& d) { return d.is_gpu() || d.is_accelerator(); }

int main() {
  const std::size_t n = 4096;
  std::setbuf(stdout, nullptr);
  std::puts("rightnow 1");
  try {
    std::vector<sycl::device> all = sycl::device::get_devices();
    if (all.empty()) { std::puts("device none"); return 0; }
    sycl::device chip = all[0];
    for (const sycl::device& d : all) if (!accelerates(chip) && accelerates(d)) chip = d;
    std::printf("device %s %s\n", chip.is_gpu() ? "gpu" : chip.is_accelerator() ? "accelerator" : chip.is_cpu() ? "cpu" : "other",
      chip.get_info<sycl::info::device::name>().c_str());
    std::vector<float> x(n), y(n);
    for (std::size_t i = 0; i < n; i++) x[i] = (float)i;
    {
      sycl::queue queue(chip);
      sycl::buffer<float, 1> a(x.data(), sycl::range<1>(n)), b(y.data(), sycl::range<1>(n));
      queue.submit([&](sycl::handler& h) {
        sycl::accessor in(a, h, sycl::read_only);
        sycl::accessor out(b, h, sycl::write_only, sycl::no_init);
        h.parallel_for(sycl::range<1>(n), [=](sycl::id<1> i) { out[i] = 2.0f * in[i] + 1.0f; });
      });
      queue.wait_and_throw();
    }
    for (std::size_t i = 0; i < n; i++) std::printf("y %.9g\n", y[i]);
  } catch (const sycl::exception& e) {
    std::fprintf(stderr, "error: %s\n", e.what());
    return 1;
  }
  return 0;
}
`;

const OPENCL = String.raw`#include <stdio.h>
#include <CL/cl.h>

#define N 4096
#define OK(what) do { if (e != CL_SUCCESS) { fprintf(stderr, "error: %s ended with %d\n", what, (int)e); return 1; } } while (0)

static const char* source =
  "kernel void line(global const float* x, global float* y) { size_t i = get_global_id(0); y[i] = 2.0f * x[i] + 1.0f; }";

int main(void) {
  static float x[N], y[N];
  const cl_device_type wanted[2] = { CL_DEVICE_TYPE_GPU | CL_DEVICE_TYPE_ACCELERATOR, CL_DEVICE_TYPE_ALL };
  cl_platform_id platforms[16];
  cl_uint count = 0, p;
  cl_device_id chip = NULL;
  cl_device_type type = 0;
  char name[256] = "", version[256] = "";
  size_t n = N;
  cl_int e;
  int i;
  setbuf(stdout, NULL);
  puts("rightnow 1");
  for (i = 0; i < N; i++) x[i] = (float)i;
  if (clGetPlatformIDs(16, platforms, &count) != CL_SUCCESS) count = 0;
  if (count > 16) count = 16;
  for (i = 0; i < 2 && !chip; i++)
    for (p = 0; p < count && !chip; p++)
      if (clGetDeviceIDs(platforms[p], wanted[i], 1, &chip, NULL) != CL_SUCCESS) chip = NULL;
  if (!chip) { puts("device none"); return 0; }
  clGetDeviceInfo(chip, CL_DEVICE_TYPE, sizeof type, &type, NULL);
  clGetDeviceInfo(chip, CL_DEVICE_NAME, sizeof name, name, NULL);
  clGetDeviceInfo(chip, CL_DEVICE_VERSION, sizeof version, version, NULL);
  printf("version %s\n", version);
  printf("device %s %s\n", type & CL_DEVICE_TYPE_GPU ? "gpu" : type & CL_DEVICE_TYPE_ACCELERATOR ? "accelerator"
    : type & CL_DEVICE_TYPE_CPU ? "cpu" : "other", name);
  cl_context context = clCreateContext(NULL, 1, &chip, NULL, NULL, &e); OK("clCreateContext");
  cl_command_queue queue = clCreateCommandQueue(context, chip, 0, &e); OK("clCreateCommandQueue");
  puts("building");
  cl_program program = clCreateProgramWithSource(context, 1, &source, NULL, &e); OK("clCreateProgramWithSource");
  e = clBuildProgram(program, 1, &chip, "", NULL, NULL); OK("clBuildProgram");
  cl_kernel line = clCreateKernel(program, "line", &e); OK("clCreateKernel");
  puts("built");
  cl_mem a = clCreateBuffer(context, CL_MEM_READ_ONLY | CL_MEM_COPY_HOST_PTR, sizeof x, x, &e); OK("clCreateBuffer");
  cl_mem b = clCreateBuffer(context, CL_MEM_WRITE_ONLY, sizeof y, NULL, &e); OK("clCreateBuffer");
  e = clSetKernelArg(line, 0, sizeof a, &a); OK("clSetKernelArg");
  e = clSetKernelArg(line, 1, sizeof b, &b); OK("clSetKernelArg");
  e = clEnqueueNDRangeKernel(queue, line, 1, NULL, &n, NULL, 0, NULL, NULL); OK("clEnqueueNDRangeKernel");
  e = clEnqueueReadBuffer(queue, b, CL_TRUE, 0, sizeof y, y, 0, NULL, NULL); OK("clEnqueueReadBuffer");
  for (i = 0; i < N; i++) printf("y %.9g\n", y[i]);
  return 0;
}
`;

const SHADER = String.raw`#version 450
layout(local_size_x = 64) in;
layout(std430, binding = 0) readonly buffer X { float x[]; };
layout(std430, binding = 1) writeonly buffer Y { float y[]; };
void main() {
  uint i = gl_GlobalInvocationID.x;
  y[i] = 2.0 * x[i] + 1.0;
}
`;

const VULKAN = String.raw`#include <stdint.h>
#include <stdio.h>
#include <vulkan/vulkan.h>

#define N 4096
#define OK(call) do { VkResult r = (call); if (r != VK_SUCCESS) { fprintf(stderr, "error: %s ended with %d\n", #call, (int)r); return 1; } } while (0)

static const char* kind(VkPhysicalDeviceType t) {
  return t == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU || t == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU || t == VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU
    ? "gpu" : t == VK_PHYSICAL_DEVICE_TYPE_CPU ? "cpu" : "other";
}
static int rank(VkPhysicalDeviceType t) {
  return t == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU ? 4 : t == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU ? 3
    : t == VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU ? 2 : t == VK_PHYSICAL_DEVICE_TYPE_OTHER ? 1 : 0;
}

int main(void) {
  static uint32_t code[16384];
  setbuf(stdout, NULL);
  puts("rightnow 1");
  FILE* file = fopen("gpu_test.spv", "rb");
  size_t size = file ? fread(code, 1, sizeof code, file) : 0;
  if (file) fclose(file);
  if (size == 0) { fputs("error: the built shader is not there\n", stderr); return 1; }

  VkApplicationInfo app = { .sType = VK_STRUCTURE_TYPE_APPLICATION_INFO, .apiVersion = VK_API_VERSION_1_0 };
  VkInstanceCreateInfo wish = { .sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, .pApplicationInfo = &app };
  VkInstance instance;
  VkResult made = vkCreateInstance(&wish, NULL, &instance);
  if (made == VK_ERROR_INCOMPATIBLE_DRIVER) { puts("device none"); return 0; }
  OK(made);
  VkPhysicalDevice all[16], chip = VK_NULL_HANDLE;
  VkPhysicalDeviceProperties read, best = { 0 };
  uint32_t count = 16;
  VkResult listed = vkEnumeratePhysicalDevices(instance, &count, all);
  if (listed != VK_INCOMPLETE) OK(listed);
  for (uint32_t i = 0; i < count; i++) {
    vkGetPhysicalDeviceProperties(all[i], &read);
    if (i == 0 || rank(read.deviceType) > rank(best.deviceType)) { chip = all[i]; best = read; }
  }
  if (count == 0) { puts("device none"); return 0; }
  printf("version %u.%u.%u\n", VK_VERSION_MAJOR(best.apiVersion), VK_VERSION_MINOR(best.apiVersion), VK_VERSION_PATCH(best.apiVersion));
  printf("device %s %s\n", kind(best.deviceType), best.deviceName);

  VkQueueFamilyProperties families[16];
  uint32_t familyCount = 16, family = 0;
  vkGetPhysicalDeviceQueueFamilyProperties(chip, &familyCount, families);
  while (family < familyCount && !(families[family].queueFlags & VK_QUEUE_COMPUTE_BIT)) family++;
  if (family == familyCount) { fputs("error: this device has no compute queue\n", stderr); return 1; }
  float priority = 1.0f;
  VkDeviceQueueCreateInfo queueWish = { .sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO, .queueFamilyIndex = family,
    .queueCount = 1, .pQueuePriorities = &priority };
  VkDeviceCreateInfo deviceWish = { .sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO, .queueCreateInfoCount = 1, .pQueueCreateInfos = &queueWish };
  VkDevice device;
  OK(vkCreateDevice(chip, &deviceWish, NULL, &device));
  VkQueue queue;
  vkGetDeviceQueue(device, family, 0, &queue);

  VkPhysicalDeviceMemoryProperties kinds;
  vkGetPhysicalDeviceMemoryProperties(chip, &kinds);
  const VkMemoryPropertyFlags shared = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
  VkBuffer buffer[2];
  VkDeviceMemory memory[2];
  float* data[2];
  for (int b = 0; b < 2; b++) {
    VkBufferCreateInfo bufferWish = { .sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO, .size = N * sizeof(float), .usage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT };
    OK(vkCreateBuffer(device, &bufferWish, NULL, &buffer[b]));
    VkMemoryRequirements needs;
    vkGetBufferMemoryRequirements(device, buffer[b], &needs);
    uint32_t k = 0;
    while (k < kinds.memoryTypeCount && !((needs.memoryTypeBits >> k & 1u) && (kinds.memoryTypes[k].propertyFlags & shared) == shared)) k++;
    if (k == kinds.memoryTypeCount) { fputs("error: no memory that both sides see\n", stderr); return 1; }
    VkMemoryAllocateInfo memoryWish = { .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, .allocationSize = needs.size, .memoryTypeIndex = k };
    OK(vkAllocateMemory(device, &memoryWish, NULL, &memory[b]));
    OK(vkBindBufferMemory(device, buffer[b], memory[b], 0));
    OK(vkMapMemory(device, memory[b], 0, VK_WHOLE_SIZE, 0, (void**)&data[b]));
  }
  for (int i = 0; i < N; i++) data[0][i] = (float)i;

  puts("building");
  VkShaderModuleCreateInfo shaderWish = { .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO, .codeSize = size, .pCode = code };
  VkShaderModule shader;
  OK(vkCreateShaderModule(device, &shaderWish, NULL, &shader));
  VkDescriptorSetLayoutBinding bindings[2] = {
    { .binding = 0, .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .descriptorCount = 1, .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT },
    { .binding = 1, .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .descriptorCount = 1, .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT } };
  VkDescriptorSetLayoutCreateInfo setWish = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO, .bindingCount = 2, .pBindings = bindings };
  VkDescriptorSetLayout setLayout;
  OK(vkCreateDescriptorSetLayout(device, &setWish, NULL, &setLayout));
  VkPipelineLayoutCreateInfo layoutWish = { .sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO, .setLayoutCount = 1, .pSetLayouts = &setLayout };
  VkPipelineLayout layout;
  OK(vkCreatePipelineLayout(device, &layoutWish, NULL, &layout));
  VkComputePipelineCreateInfo pipelineWish = { .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
    .stage = { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_COMPUTE_BIT, .module = shader, .pName = "main" },
    .layout = layout };
  VkPipeline line;
  OK(vkCreateComputePipelines(device, VK_NULL_HANDLE, 1, &pipelineWish, NULL, &line));
  puts("built");

  VkDescriptorPoolSize room = { .type = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .descriptorCount = 2 };
  VkDescriptorPoolCreateInfo poolWish = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO, .maxSets = 1, .poolSizeCount = 1, .pPoolSizes = &room };
  VkDescriptorPool pool;
  OK(vkCreateDescriptorPool(device, &poolWish, NULL, &pool));
  VkDescriptorSetAllocateInfo takeSet = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO, .descriptorPool = pool,
    .descriptorSetCount = 1, .pSetLayouts = &setLayout };
  VkDescriptorSet set;
  OK(vkAllocateDescriptorSets(device, &takeSet, &set));
  for (uint32_t b = 0; b < 2; b++) {
    VkDescriptorBufferInfo whole = { .buffer = buffer[b], .offset = 0, .range = VK_WHOLE_SIZE };
    VkWriteDescriptorSet write = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET, .dstSet = set, .dstBinding = b,
      .descriptorCount = 1, .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .pBufferInfo = &whole };
    vkUpdateDescriptorSets(device, 1, &write, 0, NULL);
  }
  VkCommandPoolCreateInfo commandPoolWish = { .sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO, .queueFamilyIndex = family };
  VkCommandPool commandPool;
  OK(vkCreateCommandPool(device, &commandPoolWish, NULL, &commandPool));
  VkCommandBufferAllocateInfo takeCommands = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO, .commandPool = commandPool,
    .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY, .commandBufferCount = 1 };
  VkCommandBuffer commands;
  OK(vkAllocateCommandBuffers(device, &takeCommands, &commands));
  VkCommandBufferBeginInfo begin = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO, .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT };
  OK(vkBeginCommandBuffer(commands, &begin));
  vkCmdBindPipeline(commands, VK_PIPELINE_BIND_POINT_COMPUTE, line);
  vkCmdBindDescriptorSets(commands, VK_PIPELINE_BIND_POINT_COMPUTE, layout, 0, 1, &set, 0, NULL);
  vkCmdDispatch(commands, N / 64, 1, 1);
  VkMemoryBarrier seen = { .sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER, .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT, .dstAccessMask = VK_ACCESS_HOST_READ_BIT };
  vkCmdPipelineBarrier(commands, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &seen, 0, NULL, 0, NULL);
  OK(vkEndCommandBuffer(commands));
  VkSubmitInfo submit = { .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .commandBufferCount = 1, .pCommandBuffers = &commands };
  OK(vkQueueSubmit(queue, 1, &submit, VK_NULL_HANDLE));
  OK(vkQueueWaitIdle(queue));
  for (int i = 0; i < N; i++) printf("y %.9g\n", data[1][i]);
  return 0;
}
`;

/** A Python program of a row. A framework that this Python does not have is not found, and that is no error. */
const python = (imports: string, packages: readonly string[], body: string): string => String.raw`import sys

print("rightnow 1", flush=True)
try:
    ${imports}
except ModuleNotFoundError as missing:
    name = (missing.name or "").split(".")[0]
    if name not in ${JSON.stringify(packages)}:
        raise
    print("absent", name, flush=True)
    sys.exit(0)

${body}`;

/** The accelerator that PyTorch itself names, and what it calls the device that holds the answers. */
const TORCH_DEVICE = String.raw`
def accelerator():
    if hasattr(torch, "accelerator"):
        found = torch.accelerator.current_accelerator() if torch.accelerator.is_available() else None
        return found.type if found is not None else None
    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else None

def answer(y):
    kind = y.device.type
    module = getattr(torch, kind, None)
    name = module.get_device_name(0) if hasattr(module, "get_device_name") else kind
    print("device", "cpu" if kind == "cpu" else "accelerator", name, flush=True)
    for value in y.cpu().tolist():
        print("y", repr(value))

device = accelerator()
if device is None:
    print("device none", flush=True)
    sys.exit(0)
x = torch.arange(4096, dtype=torch.float32, device=device)
`;

const PYTORCH = python("import torch", ["torch"], String.raw`print("version", torch.__version__, flush=True)
${TORCH_DEVICE}
answer(2.0 * x + 1.0)
`);

const TRITON = python("import torch, triton, triton.language as tl", ["torch", "triton"], String.raw`print("version", triton.__version__, flush=True)
${TORCH_DEVICE}
@triton.jit
def line(x, y, n, SIZE: tl.constexpr):
    at = tl.program_id(axis=0) * SIZE + tl.arange(0, SIZE)
    mask = at < n
    tl.store(y + at, 2.0 * tl.load(x + at, mask=mask) + 1.0, mask=mask)

y = torch.empty_like(x)
print("building", flush=True)
line[(4096 // 256,)](x, y, 4096, SIZE=256)
print("built", flush=True)
answer(y)
`);

const JAX = python("import jax, jax.numpy as jnp", ["jax", "jaxlib"], String.raw`print("version", jax.__version__, flush=True)
x = jax.device_put(jnp.arange(4096, dtype=jnp.float32), jax.devices()[0])
print("building", flush=True)
line = jax.jit(lambda x: 2.0 * x + 1.0).lower(x).compile()
print("built", flush=True)
y = line(x).block_until_ready()
chip = next(iter(y.devices()))
print("device", {"cpu": "cpu", "gpu": "gpu"}.get(chip.platform, "accelerator"), chip.device_kind, flush=True)
for value in y.tolist():
    print("y", repr(value))
`);

const MLX = python("import mlx.core as mx", ["mlx"], String.raw`print("version", mx.__version__, flush=True)
if mx.metal.is_available():
    make, place = mx.fast.metal_kernel, "thread_position_in_grid.x"
elif hasattr(mx, "cuda") and mx.cuda.is_available():
    make, place = mx.fast.cuda_kernel, "cooperative_groups::this_grid().thread_rank()"
else:
    print("device none", flush=True)
    sys.exit(0)
read = mx.device_info if hasattr(mx, "device_info") else mx.metal.device_info
x = mx.arange(4096, dtype=mx.float32)
print("building", flush=True)
line = make(name="line", input_names=["x"], output_names=["y"], source="auto i = " + place + "; y[i] = 2.0f * x[i] + 1.0f;")
# These kernels exist for the GPU alone, and the stream names it: MLX refuses them on any other device.
y = line(inputs=[x], grid=(4096, 1, 1), threadgroup=(256, 1, 1), output_shapes=[x.shape], output_dtypes=[x.dtype], stream=mx.gpu)[0]
mx.eval(y)
print("built", flush=True)
print("device gpu", read().get("device_name", "GPU"), flush=True)
for value in y.tolist():
    print("y", repr(value))
`);

const script = { build: [], start: ["{0}", "-B", "gpu_test.py"] };

export const LANGUAGES: readonly Row[] = [
  {
    id: "cuda", language: "CUDA C++", on: PC, picks: NVIDIA_PICKS,
    docs: ["https://docs.nvidia.com/cuda/cuda-compiler-driver-nvcc/index.html", "https://docs.nvidia.com/cuda/cuda-quick-start-guide/index.html",
      "https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__DEVICE.html"],
    tools: [{ names: ["nvcc"], folders: ["$CUDA_HOME/bin", "$CUDA_PATH/bin", "/usr/local/cuda/bin"] }],
    files: { "gpu_test.cu": runtimeSource("cuda", "cuda_runtime.h", "cudaDeviceProp") },
    version: ["{0}", "--version"], build: [["{0}", "-o", "{out}", "gpu_test.cu"]], start: ["{out}"],
  },
  {
    id: "hip", language: "HIP C++", on: ["linux"], picks: AMD_PICKS, libs: true,
    docs: ["https://rocm.docs.amd.com/projects/llvm-project/en/latest/reference/rocmcc.html", "https://rocm.docs.amd.com/projects/HIP/en/latest/tutorial/saxpy.html",
      "https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/device_management.html"],
    tools: [{ names: ["amdclang++"], folders: ["$ROCM_PATH/bin", "/opt/rocm/bin"] }],
    files: { "gpu_test.cpp": runtimeSource("hip", "hip/hip_runtime.h", "hipDeviceProp_t") },
    version: ["{0}", "--version"], build: [["{0}", "-x", "hip", "--offload-arch=native", "gpu_test.cpp", "--hip-link", "-o", "{out}"]], start: ["{out}"],
  },
  {
    // -framework CoreGraphics: a command line program gets no default device without it, as the page on
    // MTLCreateSystemDefaultDevice says.
    id: "metal", language: "Metal", on: ["darwin"], picks: [],
    docs: ["https://developer.apple.com/documentation/metal/performing-calculations-on-a-gpu", "https://developer.apple.com/documentation/metal/mtlcreatesystemdefaultdevice()",
      "https://developer.apple.com/library/archive/technotes/tn2339/_index.html"],
    tools: [{ names: ["xcrun"], folders: ["/usr/bin"] }],
    files: { "gpu_test.m": METAL },
    version: ["{0}", "clang", "--version"],
    build: [["{0}", "clang", "-fobjc-arc", "-framework", "Foundation", "-framework", "Metal", "-framework", "CoreGraphics", "gpu_test.m", "-o", "{out}"]],
    start: ["{out}"],
  },
  {
    id: "sycl-icpx", language: "SYCL (icpx)", on: ["linux"], picks: [], libs: true,
    docs: ["https://www.intel.com/content/www/us/en/docs/oneapi/programming-guide/2025-1/example-compilation.html",
      "https://www.intel.com/content/www/us/en/docs/oneapi/programming-guide/current/use-the-setvars-and-oneapi-vars-scripts-with-linux.html"],
    tools: [{ names: ["icpx"], folders: ["$ONEAPI_ROOT/compiler/latest/bin", "/opt/intel/oneapi/compiler/latest/bin"] }],
    files: { "gpu_test.cpp": SYCL },
    version: ["{0}", "--version"], build: [["{0}", "-fsycl", "gpu_test.cpp", "-o", "{out}"]], start: ["{out}"],
  },
  {
    id: "sycl-acpp", language: "SYCL (acpp)", on: ["linux"], picks: [],
    docs: ["https://github.com/AdaptiveCpp/AdaptiveCpp/blob/develop/doc/using-acpp.md", "https://github.com/AdaptiveCpp/AdaptiveCpp/blob/develop/doc/env_variables.md"],
    tools: [{ names: ["acpp"] }],
    files: { "gpu_test.cpp": SYCL },
    version: ["{0}", "--version"], build: [["{0}", "-O3", "-o", "{out}", "gpu_test.cpp"]], start: ["{out}"],
  },
  {
    id: "opencl", language: "OpenCL C", on: ["linux"], picks: [],
    docs: ["https://github.com/KhronosGroup/OpenCL-Guide/blob/main/chapters/getting_started_linux.md", "https://registry.khronos.org/OpenCL/sdk/3.0/docs/man/html/clGetDeviceInfo.html"],
    tools: [CC], header: { file: "include/CL/cl.h", roots: ["/usr", "/usr/local", "$CUDA_HOME", "/usr/local/cuda", "$ROCM_PATH", "/opt/rocm"] },
    files: { "gpu_test.c": OPENCL },
    build: [["{0}", "-D", "CL_TARGET_OPENCL_VERSION=120", "-I", "{root}/include", "gpu_test.c", "-o", "{out}", "-L", "{root}/lib", "-L", "{root}/lib64",
      "-Wl,-rpath={root}/lib", "-Wl,-rpath={root}/lib64", "-lOpenCL"]],
    start: ["{out}"],
  },
  {
    id: "vulkan", language: "Vulkan compute", on: ["linux"], picks: [],
    docs: ["https://github.com/google/shaderc/blob/main/glslc/README.asciidoc", "https://vulkan.lunarg.com/doc/view/latest/linux/getting_started.html",
      "https://github.com/KhronosGroup/Vulkan-Loader/blob/main/docs/LoaderApplicationInterface.md", "https://registry.khronos.org/vulkan/specs/latest/man/html/VkPhysicalDeviceType.html"],
    tools: [{ names: ["glslc"], folders: ["$VULKAN_SDK/bin"] }, CC], header: { file: "include/vulkan/vulkan.h", roots: ["$VULKAN_SDK", "/usr", "/usr/local"] },
    files: { "gpu_test.comp": SHADER, "gpu_test.c": VULKAN },
    build: [["{0}", "gpu_test.comp", "-o", "gpu_test.spv"],
      ["{1}", "-I", "{root}/include", "gpu_test.c", "-o", "{out}", "-L", "{root}/lib", "-L", "{root}/lib/VulkanLoader/lib",
        "-Wl,-rpath={root}/lib", "-Wl,-rpath={root}/lib/VulkanLoader/lib", "-lvulkan"]],
    start: ["{out}"],
  },
  {
    id: "triton", language: "Triton", on: ALL, picks: AMD_PICKS,
    docs: ["https://triton-lang.org/main/getting-started/tutorials/01-vector-add.html", "https://docs.pytorch.org/docs/stable/accelerator.html"],
    tools: [PYTHON], files: { "gpu_test.py": TRITON }, ...script,
  },
  {
    id: "jax", language: "JAX", on: ALL, picks: AMD_PICKS,
    docs: ["https://docs.jax.dev/en/latest/aot.html", "https://docs.jax.dev/en/latest/_autosummary/jax.Device.html", "https://docs.jax.dev/en/latest/gpu_memory_allocation.html"],
    tools: [PYTHON], files: { "gpu_test.py": JAX }, ...script,
  },
  {
    id: "mlx", language: "MLX", on: ["darwin", "linux"], picks: NVIDIA_PICKS,
    docs: ["https://ml-explore.github.io/mlx/build/html/dev/custom_metal_kernels.html", "https://ml-explore.github.io/mlx/build/html/python/_autosummary/mlx.core.fast.cuda_kernel.html",
      "https://ml-explore.github.io/mlx/build/html/python/_autosummary/mlx.core.device_info.html"],
    tools: [PYTHON], files: { "gpu_test.py": MLX }, ...script,
  },
  {
    id: "pytorch", language: "PyTorch", on: ALL, picks: AMD_PICKS, readyMade: true,
    docs: ["https://docs.pytorch.org/docs/stable/accelerator.html", "https://docs.pytorch.org/docs/stable/tensor_attributes.html"],
    tools: [PYTHON], files: { "gpu_test.py": PYTORCH }, ...script,
  },
];
