import type { DataAdapter } from 'obsidian'
import type { TreeState } from './order'

export const orderFile = 'mynote-order.json'
type Order = TreeState['order']
type Adapter = Pick<DataAdapter, 'exists' | 'read' | 'write'>

export function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

export function parseOrder(text: string): Order {
  const value: unknown = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.values(value).every(strings)) {
    throw Error('排序应为文件夹路径与文件名列表')
  }
  return value as Order
}

export async function readOrder(adapter: Adapter) {
  if (!await adapter.exists(orderFile)) return null
  try {
    return parseOrder(await adapter.read(orderFile))
  } catch (error) {
    throw Error('无法读取 ' + orderFile + '：' + String(error))
  }
}

export function writeOrder(adapter: Adapter, order: Order) {
  return adapter.write(orderFile, JSON.stringify(order, null, 2) + '\n')
}
