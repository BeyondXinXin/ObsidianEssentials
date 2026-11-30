import { App, Modal, Notice, Setting } from 'obsidian'

export function ask(app: App, title: string, fields: [string, string][], submit: (values: string[]) => Promise<void> | void) {
  const modal = new Modal(app)
  modal.setTitle(title)
  const form = modal.contentEl.createEl('form')
  const inputs = fields.map(([label, value]) => {
    let input!: HTMLInputElement
    new Setting(form).setName(label).addText(field => {
      input = field.inputEl
      field.setValue(value)
      field.inputEl.ariaLabel = label
    })
    return input
  })
  const button = form.createEl('button', { cls: 'mod-cta', text: '确定', type: 'submit' })
  form.onsubmit = async event => {
    event.preventDefault()
    button.disabled = true
    try {
      await submit(inputs.map(input => input.value))
      modal.close()
    } catch (error) {
      new Notice(String(error))
      button.disabled = false
    }
  }
  modal.open()
  inputs[0]?.focus()
  inputs[0]?.select()
}
