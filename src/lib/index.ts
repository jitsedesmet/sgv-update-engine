import {QueryEngine} from '@comunica/query-sparql-file';
import {OperationHandler} from './Operations/OperationHandler';
import {parseOperation} from './Operations/OperationParser';
import {SGVParser} from './sgv/SGVParser';

export class SgvEngine {
  private constructor(private queryEngine: QueryEngine, private operationHandler: OperationHandler) {
  }

  /**
   * Creates an engine that follows the storage guidance of a pod.
   * @param queryEngine - the engine used to access the pod
   * @param pod - the URI of the pod
   * @returns the created engine
   */
  public static async init(queryEngine: QueryEngine, pod: string): Promise<SgvEngine> {
    const parsedSgv = (await SGVParser.init(queryEngine, pod)).parse();
    return new SgvEngine(queryEngine, new OperationHandler(queryEngine, parsedSgv));
  }

  /**
   * Executes an update query that alters a single resource.
   * @param query - the SPARQL update query, in which `<>` identifies a new resource
   * @param dryRun - whether to only compute the result, without altering the pod
   * @returns the URI of the resulting resource, or undefined when no resource remains
   */
  public async performOperation(query: string, dryRun: boolean): Promise<string | undefined> {
    return this.operationHandler.handleOperation(await parseOperation(this.queryEngine, query), dryRun);
  }
}
