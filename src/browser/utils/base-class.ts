import { LoggedService, type Logger } from '../../contracts'

export class BrowserBaseAction extends LoggedService {
  protected retryCount: number = 0
  protected selector: string = ''
  protected currentSelector: string = ''
  protected shouldContinueLoop: boolean = true

  constructor(logger?: Logger) {
    super(logger)
  }
}
