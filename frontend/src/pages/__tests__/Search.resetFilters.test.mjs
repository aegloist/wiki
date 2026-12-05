import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { parse as parseJs } from '@babel/parser'
import { parse as parseSfc } from '@vue/compiler-sfc'

const component = readFileSync(new URL('../Search.vue', import.meta.url), 'utf8')
const source = parseSfc(component).descriptor.scriptSetup.content
const statements = parseJs(source, { sourceType: 'module' }).program.body
const methods = ['tagsInQuery', 'withoutTags', 'syncTags', 'defaultFilterParams', 'resetFilters', 'performSearch']
const constants = ['tagsInQueryRgx', 'RESULTS_LIMIT']
const selected = statements.filter(statement =>
  methods.includes(statement.id?.name) ||
  statement.declarations?.some(declaration => constants.includes(declaration.id?.name))
)
assert.equal(selected.length, methods.length + constants.length)
const watcher = statements.find(statement =>
  statement.type === 'ExpressionStatement' &&
  statement.expression.callee?.name === 'watch' &&
  source.slice(statement.expression.arguments[0].start, statement.expression.arguments[0].end).includes('route.query')
)
assert.ok(watcher)
const code = [...selected, watcher].map(statement => source.slice(statement.start, statement.end)).join('\n') + '\nresetFilters()'

async function checkReset(query, expectedWords) {
  const store = { search: query, defaultLocaleFilter: 'en' }
  const state = {
    params: { filterPath: 'staff', filterLocale: ['fr'], filterEditor: 'markdown', filterPublishState: 'draft', orderBy: 'updatedAt', orderByDirection: 'asc' },
    selectedTags: ['HR'], results: [{ title: 'stale' }], total: 1, loading: 0
  }
  let route, request, routeCheck, onRouteChange
  vm.runInNewContext(code, {
    state, siteStore: store, route: {},
    difference: (items, removed) => items.filter(item => !removed.includes(item)),
    router: { replace(nextRoute) { route = nextRoute; routeCheck = onRouteChange(nextRoute.query) } },
    API_CLIENT: { get(_path, options) { request = options.searchParams; return { json: async () => ({ results: [], totalHits: 0 }) } } },
    watch(_getter, callback) { onRouteChange = callback }
  })
  await routeCheck
  assert.equal(route.query.q, expectedWords)
  assert.equal(store.search, expectedWords)
  assert.equal(state.selectedTags.length, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(state.params)), {
    filterPath: '', filterLocale: ['en'], filterEditor: '', filterPublishState: '', orderBy: 'updatedAt', orderByDirection: 'asc'
  })
  if (expectedWords) {
    assert.equal(request.query, expectedWords)
    assert.equal(request.orderBy, 'updatedAt')
    assert.equal(request.tags, undefined)
  } else {
    assert.equal(request, undefined)
    assert.equal(state.results.length, 0)
    assert.equal(state.total, 0)
  }
}

test('reset clears filters while preserving search words and sort', () => checkReset('onboarding #HR', 'onboarding'))
test('reset clears results when the query only contains a tag', () => checkReset('#HR', ''))
