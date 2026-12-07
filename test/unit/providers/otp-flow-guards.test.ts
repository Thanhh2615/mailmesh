import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserUtilActionContext } from '../../../src/browser/utils'
import {
  BrowserInputService,
  ErrorPageHandler,
  OtpRetrievalService,
  RecoveryHelperService,
  switchFluentProofIfMismatched,
  ValidationService,
  waitForProofSubmissionSettle,
} from '../../../src/browser/utils'
import type * as utilsModule from '../../../src/utils'
import { delay } from '../../../src/utils'

const mockLogger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

vi.mock('../../../src/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof utilsModule>()),
  delay: vi.fn().mockResolvedValue(undefined),
}))

interface MockNode {
  visible?: boolean
  disabled?: boolean
  text?: string
  value?: string
  click?: () => Promise<void> | void
  clear?: () => Promise<void> | void
  fill?: (v: string) => Promise<void> | void
  focus?: () => Promise<void> | void
  press?: (k: string) => Promise<void> | void
  pressSequentially?: (v: string, opts?: { delay?: number }) => Promise<void> | void
}

function createMockHarness(
  options: {
    nodes?: Record<string, MockNode | MockNode[]>
    url?: string
    email?: string
    recoveryEmail?: string
    getElementExist?: (selectors: string[]) => Promise<string | undefined> | string | undefined
    evaluate?: (fnStr: string, args: unknown[]) => unknown
    listMessages?: ReturnType<typeof vi.fn>
    getMessage?: ReturnType<typeof vi.fn>
  } = {},
) {
  const nodes = options.nodes ?? {}
  const resolveList = (sel: string): MockNode[] => {
    const entry = nodes[sel]
    if (!entry) {
      return []
    }
    return Array.isArray(entry) ? entry : [entry]
  }
  const makeNodeApi = (sel: string, index: number) => {
    const getNode = () => resolveList(sel)[index]
    return {
      count: vi.fn().mockImplementation(async () => resolveList(sel).length),
      isVisible: vi.fn().mockImplementation(async () => getNode()?.visible ?? false),
      isDisabled: vi.fn().mockImplementation(async () => getNode()?.disabled ?? false),
      textContent: vi.fn().mockImplementation(async () => getNode()?.text ?? ''),
      inputValue: vi.fn().mockImplementation(async () => getNode()?.value ?? ''),
      click: vi.fn().mockImplementation(async () => {
        await getNode()?.click?.()
      }),
      clear: vi.fn().mockImplementation(async () => {
        const node = getNode()
        if (node) {
          node.value = ''
        }
        await node?.clear?.()
      }),
      fill: vi.fn().mockImplementation(async (val: string) => {
        const node = getNode()
        if (node) {
          node.value = val
        }
        await node?.fill?.(val)
      }),
      focus: vi.fn().mockImplementation(async () => {
        await getNode()?.focus?.()
      }),
      press: vi.fn().mockImplementation(async (k: string) => {
        await getNode()?.press?.(k)
      }),
      pressSequentially: vi
        .fn()
        .mockImplementation(async (val: string, opts?: { delay?: number }) => {
          const node = getNode()
          if (node) {
            node.value = (node.value ?? '') + val
          }
          await node?.pressSequentially?.(val, opts)
        }),
    }
  }

  const locatorCache = new Map<
    string,
    ReturnType<typeof makeNodeApi> & {
      first: () => ReturnType<typeof makeNodeApi>
      nth: (i: number) => ReturnType<typeof makeNodeApi>
    }
  >()

  const smartLocator = vi.fn().mockImplementation((sel: string) => {
    let cached = locatorCache.get(sel)
    if (!cached) {
      const nthCache = new Map<number, ReturnType<typeof makeNodeApi>>()
      const getNth = (idx: number) => {
        let item = nthCache.get(idx)
        if (!item) {
          item = makeNodeApi(sel, idx)
          nthCache.set(idx, item)
        }
        return item
      }
      cached = {
        ...getNth(0),
        first: () => getNth(0),
        nth: (i: number) => getNth(i),
      }
      locatorCache.set(sel, cached)
    }
    return cached
  })

  const smartEvaluate = {
    evaluateWithParams: vi.fn().mockImplementation(async (fnStr: string, args: unknown[]) => {
      if (options.evaluate) {
        return options.evaluate(fnStr, args)
      }
      return false
    }),
  }

  const pageActions = {
    getElementExistFromListDisplayed: vi.fn().mockImplementation(async (sels: string[]) => {
      if (options.getElementExist) {
        return options.getElementExist(sels)
      }
      for (const s of sels) {
        if (resolveList(s).some((n) => n.visible)) {
          return s
        }
      }
      return undefined
    }),
  }

  const navigation = { needGoto: vi.fn().mockResolvedValue(undefined) }

  const ctx = {
    logger: mockLogger,
    account: {
      uid: 'u1',
      email: options.email ?? 'acc@hotmail.com',
      password: 'secret',
      recoveryEmail: options.recoveryEmail ?? 'traverseukm802042@fviainboxes.com',
      recoveryEmailPassword: '',
      accessToken: '',
      refreshToken: '',
      phoneNumber: '',
    },
    preExistingFviainboxesIds: new Map<string, Set<string>>(),
    logUpdate: vi.fn().mockResolvedValue(true),
    tempMail: {
      fviainboxes: {
        getListMessages: options.listMessages ?? vi.fn().mockResolvedValue({ result: [] }),
        getMessage: options.getMessage ?? vi.fn().mockResolvedValue(''),
        listDomain: vi.fn().mockResolvedValue({ result: ['fviainboxes.com'] }),
      },
      inboxes: { listDomain: vi.fn().mockResolvedValue([]) },
      mailTm: { listDomain: vi.fn().mockResolvedValue({ 'hydra:member': [] }) },
      smvmail: { listDomain: vi.fn().mockResolvedValue([]) },
      guerrilla: { listDomain: vi.fn().mockResolvedValue([]) },
      moakt: { listDomain: vi.fn().mockResolvedValue([]) },
      emailFake: { listDomain: vi.fn().mockResolvedValue([]) },
    },
    browserDriver: {
      getPage: () => ({
        url: () => options.url ?? 'https://login.live.com/ppsecure/post.srf',
        reload: vi.fn().mockResolvedValue(undefined),
        smartActions: { smartLocator, smartEvaluate },
      }),
      getActions: () => ({ pageActions, navigation }),
    },
  } as unknown as BrowserUtilActionContext

  return { ctx, smartLocator, smartEvaluate, navigation }
}

describe('otp flow guards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('snapshots pre-send unread IDs during inputOldMailRecovery and skips stale seen/older unread IDs in getOtpMail', async () => {
    const preExisting = [
      {
        id: 'pre-unread',
        from: 'account-security-noreply@accountprotection.microsoft.com',
        subject: 'Old code',
        createdAt: 1700000200,
        seenAt: -1,
      },
      {
        id: 'old-unread',
        from: 'account-security-noreply@accountprotection.microsoft.com',
        subject: 'Even older unread',
        createdAt: 1700000050,
        seenAt: -1,
      },
      {
        id: 'old-seen',
        from: 'account-security-noreply@accountprotection.microsoft.com',
        subject: 'Seen',
        createdAt: 1700000100,
        seenAt: 1700000105,
      },
    ]
    const listMessages = vi
      .fn()
      .mockResolvedValueOnce({ result: [preExisting[0]] })
      .mockResolvedValueOnce({ result: [] })
      .mockResolvedValueOnce({ result: preExisting })
      .mockResolvedValueOnce({
        result: [
          ...preExisting,
          {
            id: 'fresh-otp',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Fresh',
            createdAt: 1700000300,
            seenAt: -1,
          },
        ],
      })
    const getMessage = vi.fn().mockResolvedValue('Your single-use code is: 654321')

    const { ctx } = createMockHarness({
      recoveryEmail: 'user@fviainboxes.com',
      nodes: {
        '#proof-confirmation-email-input': { visible: true },
        '[data-testid="subtitle"]': {
          visible: true,
          text: 'We will send a code to us*****@fviainboxes.com',
        },
        'button[data-testid="primaryButton"]': { visible: true, disabled: false },
      },
      listMessages,
      getMessage,
    })

    const browserInput = new BrowserInputService(ctx)
    const otpService = new OtpRetrievalService(ctx, browserInput)

    await browserInput.inputOldMailRecovery(
      '#proof-confirmation-email-input',
      'user@fviainboxes.com',
      vi.fn(),
    )
    const code = await otpService.getOtpMail('user@fviainboxes.com', '', 3)

    expect(code).toBe('654321')
    expect(getMessage).toHaveBeenCalledTimes(1)
    expect(getMessage).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'fresh-otp' }))
  })

  it('types 6-box codeEntry via pressSequentially without submitFluentForm, ignores empty alert, and surfaces real error', async () => {
    const seqCalls: Array<[number, string]> = []
    const focusCalls: number[] = []
    const fillCalls: Array<[number, string]> = []
    const nodes: Record<string, MockNode | MockNode[]> = {}

    for (let i = 0; i < 6; i++) {
      const idx = i
      nodes[`input[id="codeEntry-${idx}"]`] = {
        visible: true,
        disabled: true,
        focus: () => {
          focusCalls.push(idx)
        },
        pressSequentially: (val: string) => {
          seqCalls.push([idx, val])
          if (idx === 2) {
            (nodes[`input[id="codeEntry-${idx}"]`] as MockNode).value = ''
          }
        },
        fill: (val: string) => {
          fillCalls.push([idx, val])
        },
      }
    }
    nodes['[role="alert"]'] = [
      { visible: true, text: '   ' },
      { visible: true, text: 'That code is incorrect. Check the code and try again.' },
    ]
    nodes['[role="progressbar"]'] = { visible: true }

    const { ctx, smartEvaluate } = createMockHarness({
      nodes,
      evaluate: (fnStr) => fnStr.includes('getElementById("codeEntry-0")'),
    })
    const browserInput = new BrowserInputService(ctx)
    const otpService = new OtpRetrievalService(ctx, browserInput)
    vi.spyOn(otpService, 'getOtpMail').mockResolvedValue('112345')
    const cb = vi.fn()

    await otpService.fillOtpFromEmail('input[id="codeEntry-0"]', 'u@fviainboxes.com', '', cb)

    expect(seqCalls).toEqual([
      [0, '1'],
      [1, '1'],
      [2, '2'],
      [3, '3'],
      [4, '4'],
      [5, '5'],
    ])
    expect(focusCalls).toEqual([1, 2, 3, 4, 5])
    expect(fillCalls).toEqual([[2, '2']])
    expect(smartEvaluate.evaluateWithParams).not.toHaveBeenCalledWith(
      expect.stringContaining('requestSubmit'),
      expect.anything(),
    )
    expect(cb).toHaveBeenCalledWith(
      'custom_failed|That code is incorrect. Check the code and try again.',
    )
  })

  it('clicks manual submit once only when spinner is absent and codeEntry-0 is enabled; skips click when unmounted on auto-submit', async () => {
    const manualSubmitClick = vi.fn()
    const buildBoxes = (unmountAfterFill: boolean, spinnerVisible: boolean) => {
      const nodes: Record<string, MockNode | MockNode[]> = {}
      for (let i = 0; i < 6; i++) {
        nodes[`input[id="codeEntry-${i}"]`] = { visible: true, disabled: false }
      }
      nodes['button[data-testid="primaryButton"]'] = {
        visible: true,
        click: () => {
          manualSubmitClick()
          for (let i = 0; i < 6; i++) {
            delete nodes[`input[id="codeEntry-${i}"]`]
          }
        },
      }
      if (spinnerVisible) {
        nodes['[role="progressbar"]'] = { visible: true }
      }
      if (unmountAfterFill) {
        const lastBox = nodes['input[id="codeEntry-5"]'] as MockNode
        const origSeq = lastBox.pressSequentially
        lastBox.pressSequentially = (val: string, opts?: { delay?: number }) => {
          origSeq?.(val, opts)
          for (let i = 0; i < 6; i++) {
            delete nodes[`input[id="codeEntry-${i}"]`]
          }
        }
      }
      return nodes
    }

    const spinnerHarness = createMockHarness({ nodes: buildBoxes(false, true) })
    const spinnerOtp = new OtpRetrievalService(
      spinnerHarness.ctx,
      new BrowserInputService(spinnerHarness.ctx),
    )
    vi.spyOn(spinnerOtp, 'getOtpMail').mockResolvedValue('654321')
    await spinnerOtp.fillOtpFromEmail('input[id="codeEntry-0"]', 'u@fviainboxes.com', '', vi.fn())
    expect(manualSubmitClick).not.toHaveBeenCalled()

    const autoHarness = createMockHarness({ nodes: buildBoxes(true, false) })
    const autoOtp = new OtpRetrievalService(autoHarness.ctx, new BrowserInputService(autoHarness.ctx))
    vi.spyOn(autoOtp, 'getOtpMail').mockResolvedValue('654321')
    await autoOtp.fillOtpFromEmail('input[id="codeEntry-0"]', 'u@fviainboxes.com', '', vi.fn())
    expect(manualSubmitClick).not.toHaveBeenCalled()

    const manualHarness = createMockHarness({ nodes: buildBoxes(false, false) })
    const manualOtp = new OtpRetrievalService(
      manualHarness.ctx,
      new BrowserInputService(manualHarness.ctx),
    )
    vi.spyOn(manualOtp, 'getOtpMail').mockResolvedValue('654321')
    await manualOtp.fillOtpFromEmail('input[id="codeEntry-0"]', 'u@fviainboxes.com', '', vi.fn())
    expect(manualSubmitClick).toHaveBeenCalledTimes(1)
  })

  it('performs two-step Fluent proof switch across callers and handles bidi subtitles, hidden duplicates, and no-link mismatch', async () => {
    const events: string[] = []
    const footerButtonsSelector
      = '[data-testid="viewFooter"] [role="button"], [data-testid="viewFooter"] button'
    const nodes: Record<string, MockNode | MockNode[]> = {
      '[data-testid="subtitle"]': [
        { visible: false, text: 'stale' },
        { visible: true, text: 'If \u202Atr*****@getnada.info\u202C matches your account' },
      ],
      '#proof-confirmation-email-input': { visible: true },
      'button[data-testid="primaryButton"]': {
        visible: true,
        disabled: false,
        click: () => {
          events.push('submit-proof')
          delete nodes['#proof-confirmation-email-input']
        },
      },
      [footerButtonsSelector]: [
        {
          visible: true,
          text: 'Send a code to tr*****@fviainboxes.com',
          click: () => {
            events.push('click-send-code')
            nodes['[data-testid="subtitle"]'] = {
              visible: true,
              text: 'If tr*****@fviainboxes.com matches your account',
            }
          },
        },
        {
          visible: true,
          text: 'Already received a code?',
          click: () => {
            events.push('click-already-code')
            vi.mocked(delay).mockImplementationOnce(async () => {
              nodes[footerButtonsSelector] = (nodes[footerButtonsSelector] as MockNode[]).slice(
                0,
                1,
              )
            })
          },
        },
      ],
    }

    const { ctx } = createMockHarness({
      recoveryEmail: 'traverseukm802042@fviainboxes.com',
      nodes,
    })
    const browserInput = new BrowserInputService(ctx)
    await browserInput.checkInputMail(
      '#proof-confirmation-email-input',
      'traverseukm802042@fviainboxes.com',
      vi.fn(),
    )
    expect(events).toEqual(['click-already-code', 'click-send-code', 'submit-proof'])

    const mismatchHarness = createMockHarness({
      recoveryEmail: 'traverseukm802042@fviainboxes.com',
      nodes: {
        '#proof-confirmation-email-input': { visible: true },
        '[data-testid="subtitle"]': {
          visible: true,
          text: 'We will send a code to ot*****@gmail.com',
        },
      },
    })
    const recoveryHelper = new RecoveryHelperService(
      mismatchHarness.ctx,
      new ValidationService(mismatchHarness.ctx),
    )
    await recoveryHelper.submitRecoveryProof(vi.fn())
    expect(
      mismatchHarness.smartLocator('#proof-confirmation-email-input').fill,
    ).not.toHaveBeenCalled()

    const settleHarness = createMockHarness({
      nodes: {
        '#proof-confirmation-email-input': { visible: true },
        'input[id="codeEntry-0"]': { visible: true },
      },
    })
    await expect(
      waitForProofSubmissionSettle(
        settleHarness.ctx.browserDriver,
        '#proof-confirmation-email-input',
        500,
      ),
    ).resolves.toBeUndefined()
    expect(
      await switchFluentProofIfMismatched(
        mismatchHarness.ctx,
        '#proof-confirmation-email-input',
        'traverseukm802042@fviainboxes.com',
      ),
    ).toBe(false)
  })

  it('switches from wrong-proof codeEntry screen only once per email after proof input settles', async () => {
    const footerButtonsSelector
      = '[data-testid="viewFooter"] [role="button"], [data-testid="viewFooter"] button'
    let footerClicks = 0
    const nodes: Record<string, MockNode | MockNode[]> = {
      'input[id="codeEntry-0"]': { visible: true },
      [footerButtonsSelector]: [
        {
          visible: true,
          text: 'Send a code to tr*****@fviainboxes.com',
          click: () => {
            footerClicks++
            if (footerClicks === 2) {
              nodes['#proof-confirmation-email-input'] = { visible: true }
              nodes['[data-testid="subtitle"]'] = {
                visible: true,
                text: 'Enter tr*****@fviainboxes.com',
              }
            }
          },
        },
      ],
    }

    const { ctx } = createMockHarness({ nodes })
    const otpService = new OtpRetrievalService(ctx, new BrowserInputService(ctx))
    const getOtpSpy = vi.spyOn(otpService, 'getOtpMail').mockResolvedValue(undefined)

    await otpService.fillOtpFromEmail(
      'input[id="codeEntry-0"]',
      'traverseukm802042@fviainboxes.com',
      '',
      vi.fn(),
    )
    expect(getOtpSpy).not.toHaveBeenCalled()

    await otpService.fillOtpFromEmail(
      'input[id="codeEntry-0"]',
      'traverseukm802042@fviainboxes.com',
      '',
      vi.fn(),
    )
    expect(getOtpSpy).not.toHaveBeenCalled()

    await otpService.fillOtpFromEmail(
      'input[id="codeEntry-0"]',
      'traverseukm802042@fviainboxes.com',
      '',
      vi.fn(),
    )
    expect(footerClicks).toBe(2)
    expect(getOtpSpy).toHaveBeenCalledTimes(1)
  })

  it('protects active login.live.com/ppsecure flows during ErrorPageHandler.handleErrorUrl', async () => {
    const activeHarness = createMockHarness({
      url: 'https://login.live.com/ppsecure/post.srf',
      evaluate: () => true,
    })
    const activeHandler = new ErrorPageHandler({
      browserDriver: activeHarness.ctx.browserDriver,
      logger: mockLogger,
    })
    expect(
      await activeHandler.handleErrorUrl({
        errorPageSelectors: ['#error'],
        redirectOnSelectorFound: 'https://a.test',
        redirectOnNoSelector: 'https://b.test',
      }),
    ).toEqual({ handled: false, selector: null })
    expect(activeHarness.navigation.needGoto).not.toHaveBeenCalled()

    let evalCount = 0
    const idleHarness = createMockHarness({
      url: 'https://login.live.com/ppsecure/post.srf',
      evaluate: () => {
        evalCount++
        return false
      },
    })
    const idleHandler = new ErrorPageHandler({
      browserDriver: idleHarness.ctx.browserDriver,
      logger: mockLogger,
    })
    expect(
      await idleHandler.handleErrorUrl({
        errorPageSelectors: ['#error'],
        redirectOnSelectorFound: 'https://a.test',
        redirectOnNoSelector: 'https://b.test',
      }),
    ).toMatchObject({ handled: true })
    expect(evalCount).toBe(2)
    expect(idleHarness.navigation.needGoto).toHaveBeenCalledWith('https://b.test')
  })
})
