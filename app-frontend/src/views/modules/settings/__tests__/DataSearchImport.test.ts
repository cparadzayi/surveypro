// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { harbenSearchCsv, harbenFieldCsv, harbenParcels } from '../../../../utils/__tests__/fixtures/harbenParkSearch'
import { parseFieldCsv } from '../../../../utils/dataSearch'

const posted: any[] = []
const created: any[] = []
vi.mock('@/services/api', () => ({
  default: {
    get: vi.fn(async () => ({ data: { projects: [{ id: 16, name: 'Masunungure Subdivision C of Lot 4', working_directory: 'Documents/SurveyPro/X', central_meridian: '29' }] } })),
    post: vi.fn(async (url: string, body: FormData) => { posted.push([url, body.get('filePath')]); return { data: { ok: true } } }),
  },
}))
vi.mock('@/services/spatial', () => ({ listCoordinatePoints: vi.fn(async () => parseFieldCsv(harbenFieldCsv)) }))
vi.mock('@/services/adoptedBeacons', () => ({ listAdoptedBeacons: vi.fn(async () => []) }))
vi.mock('@/services/cadastralBase', () => ({
  createBaseParcel: vi.fn(async (b: any) => { created.push(b); return { id: created.length, designation: b.designation ?? b.road_name } }),
  baseError: (_e: any, f: string) => f,
}))

import DataSearchImport from '../DataSearchImport.vue'

let app: App, root: HTMLElement
const flush = async () => { for (let i = 0; i < 6; i++) { await nextTick(); await new Promise(r => setTimeout(r, 0)) } }
const set = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) => {
  el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); await flush()
}
beforeEach(async () => {
  posted.length = 0; created.length = 0
  root = document.createElement('div'); document.body.appendChild(root)
  app = createApp(DataSearchImport); app.mount(root); await flush()
})
afterEach(() => { app.unmount(); root.remove() })

describe('Data search screen (Harben Park)', () => {
  it('reads the project, transforms the search, previews the parcels and adds them', async () => {
    await set(root.querySelector<HTMLSelectElement>('#ds-project')!, '16')
    expect(root.textContent).toMatch(/10 points from Masunungure/)
    expect(root.querySelector<HTMLSelectElement>('#ds-zone')!.value).toBe('29')
    await set(root.querySelector<HTMLInputElement>('#ds-ref')!, 'Harben Park search')
    await set(root.querySelector<HTMLTextAreaElement>('[aria-label="Co-ordinate list"]')!, harbenSearchCsv)
    expect(root.textContent).toMatch(/A9 set aside by para 7\(5\)/)
    expect(root.textContent).toMatch(/no: placed in this survey/)
    await set(root.querySelector<HTMLTextAreaElement>('[aria-label="Parcels"]')!, harbenParcels)
    const rows = root.querySelectorAll('section:last-of-type tbody tr')
    expect(rows.length).toBe(8)
    expect(root.textContent).toMatch(/2\.0232/)   // Subdivision F; the search gives 2.0234
    const add = Array.from(root.querySelectorAll('button')).find(b => /Add 8 parcels/.test(b.textContent!))!
    expect(add.disabled).toBe(false)
    add.click(); await flush()
    expect(created).toHaveLength(8)
    expect(created.every(b => b.status === 'lodged' && b.lo_zone === 29)).toBe(true)
    expect(posted.map(p => p[1])).toEqual(['Documents/SurveyPro/X/input/searches/Harben Park search - coordinate list.csv'])
    expect(root.textContent).toMatch(/Subdivision E of Lot 4 of The Umsungwe Block: added/)
    // what was added leaves the list, so it cannot be added twice
    expect(root.querySelector<HTMLTextAreaElement>('[aria-label="Parcels"]')!.value).toBe('')
  })
})
