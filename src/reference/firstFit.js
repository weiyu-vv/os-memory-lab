/** 个人实验专用。组内模型保证 blocks 按地址递增。 */
export function pickFirstFit(blocks, request) {
  return blocks.findIndex((block) => block.state === 'free' && block.size >= request);
}
