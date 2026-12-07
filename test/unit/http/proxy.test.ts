import { HttpProxyAgent } from 'http-proxy-agent'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'
import { describe, expect, it } from 'vitest'
import type { ProxyConfig } from '../../../src/contracts'
import { createProxyAgents } from '../../../src/http/proxy'

describe('createProxyAgents', () => {
  it('returns HttpProxyAgent and HttpsProxyAgent for HTTP proxy', () => {
    const config: ProxyConfig = { host: '127.0.0.1', port: 8080, protocol: 'http' }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(HttpProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(HttpsProxyAgent)
  })

  it('returns SocksProxyAgent for both agents with socks5 proxy', () => {
    const config: ProxyConfig = { host: '127.0.0.1', port: 1080, protocol: 'socks5' }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(SocksProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(SocksProxyAgent)
    expect(agents.httpAgent).toBe(agents.httpsAgent)
  })

  it('returns SocksProxyAgent for both agents with socks4 proxy', () => {
    const config: ProxyConfig = { host: '127.0.0.1', port: 1080, protocol: 'socks4' }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(SocksProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(SocksProxyAgent)
    expect(agents.httpAgent).toBe(agents.httpsAgent)
  })

  it('includes auth credentials in proxy URL when auth is provided', () => {
    const config: ProxyConfig = {
      host: '127.0.0.1',
      port: 8080,
      protocol: 'http',
      auth: { username: 'user', password: 'pass' },
    }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(HttpProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(HttpsProxyAgent)
  })

  it('includes auth credentials for SOCKS proxy', () => {
    const config: ProxyConfig = {
      host: '127.0.0.1',
      port: 1080,
      protocol: 'socks5',
      auth: { username: 'user', password: 'pass' },
    }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(SocksProxyAgent)
    expect(agents.httpAgent).toBe(agents.httpsAgent)
  })

  it('defaults protocol to http when not specified', () => {
    const config: ProxyConfig = { host: '127.0.0.1', port: 8080 }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(HttpProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(HttpsProxyAgent)
  })

  it('supports HTTPS protocol proxy', () => {
    const config: ProxyConfig = { host: '127.0.0.1', port: 443, protocol: 'https' }
    const agents = createProxyAgents(config)

    expect(agents.httpAgent).toBeInstanceOf(HttpProxyAgent)
    expect(agents.httpsAgent).toBeInstanceOf(HttpsProxyAgent)
  })

  it('percent-encodes proxy auth credentials containing special URL characters', () => {
    const agents = createProxyAgents({
      host: '127.0.0.1',
      port: 8080,
      protocol: 'http',
      auth: { username: 'user@corp:dev', password: 'p/a?s#s%1' },
    })

    const httpProxyUrl = (agents.httpAgent as HttpProxyAgent<string>).proxy.href
    expect(httpProxyUrl).toContain('user%40corp%3Adev:p%2Fa%3Fs%23s%251@127.0.0.1:8080')
  })
})
