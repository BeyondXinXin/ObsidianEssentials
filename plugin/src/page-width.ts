import type Essentials from './main'

export type PageWidth = 700 | 900 | 'full'

const widths: readonly PageWidth[] = [700, 900, 'full']

export function installPageWidth(plugin: Essentials) {
  const { workspace } = plugin.app
  const documents = new Set<Document>()
  function attach(doc: Document) {
    if (documents.has(doc)) return
    documents.add(doc)
    doc.body.dataset.oeWidth = String(plugin.state.width)
  }
  function detach(doc: Document) {
    delete doc.body.dataset.oeWidth
    documents.delete(doc)
  }
  attach(workspace.rootSplit.win.document)
  workspace.iterateAllLeaves(leaf => attach(leaf.getContainer().win.document))
  plugin.registerEvent(workspace.on('window-open', (_, win) => attach(win.document)))
  plugin.registerEvent(workspace.on('window-close', (_, win) => detach(win.document)))
  plugin.register(() => documents.forEach(detach))

  return () => {
    plugin.state.width = widths[(widths.indexOf(plugin.state.width) + 1) % widths.length]
    for (const doc of documents) doc.body.dataset.oeWidth = String(plugin.state.width)
    plugin.persist()
  }
}
