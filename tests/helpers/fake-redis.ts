/** An in-memory stand-in for Upstash Redis, so tests run the real services. */
export class FakeRedis {
  store = new Map<string, unknown>()
  ttl = new Map<string, number>()
  /** Commands that should fail, as if the database were down. */
  broken = new Set<string>()

  private run<T>(command: string, work: () => T): Promise<T> {
    return this.broken.has(command) || this.broken.has('*')
      ? Promise.reject(new Error(`redis down: ${command}`))
      : Promise.resolve(work())
  }
  private setAt(key: string) {
    const found = this.store.get(key)
    if (found instanceof Set) return found as Set<string>
    const made = new Set<string>()
    this.store.set(key, made)
    return made
  }

  get = (key: string) => this.run('get', () => this.store.get(key) ?? null)
  mget = (...keys: string[]) =>
    this.run('mget', () => keys.map(k => this.store.get(k) ?? null))
  exists = (key: string) =>
    this.run('exists', () => (this.store.has(key) ? 1 : 0))
  set = (
    key: string,
    value: unknown,
    options: { ex?: number; nx?: boolean } = {}
  ) =>
    this.run('set', () => {
      if (options.nx && this.store.has(key)) return null
      this.store.set(key, value)
      if (options.ex) this.ttl.set(key, options.ex)
      return 'OK'
    })
  del = (...keys: string[]) =>
    this.run('del', () => keys.filter(k => this.store.delete(k)).length)
  expire = (key: string, seconds: number) =>
    this.run('expire', () => {
      this.ttl.set(key, seconds)
      return 1
    })
  incrby = (key: string, by: number) =>
    this.run('incrby', () => {
      const next = Number(this.store.get(key) ?? 0) + by
      this.store.set(key, next)
      return next
    })
  sadd = (key: string, member: string) =>
    this.run('sadd', () => {
      const set = this.setAt(key)
      if (set.has(member)) return 0
      set.add(member)
      return 1
    })
  srem = (key: string, member: string) =>
    this.run('srem', () => (this.setAt(key).delete(member) ? 1 : 0))
  scard = (key: string) => this.run('scard', () => this.setAt(key).size)
  smembers = (key: string) => this.run('smembers', () => [...this.setAt(key)])

  reset() {
    this.store.clear()
    this.ttl.clear()
    this.broken.clear()
  }
}
