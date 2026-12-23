import {parseOperation} from './Operations/OperationParser';
import {SGVParser} from './sgv/SGVParser';
import {QueryEngine} from '@comunica/query-sparql-file';
import type {ParsedSGV} from './sgv/treeStructure/ParsedSGV';

export class SgvEngine {
  private constructor(private queryEngine: QueryEngine, public pod: string, private parsedSgv: ParsedSGV) {
  }

  /**
   * Creates an engine that follows the storage guidance of a pod.
   * @param queryEngine - the engine used to access the pod
   * @param pod - the URI of the pod
   * @returns the created engine
   */
  public static async init(queryEngine: QueryEngine, pod: string): Promise<SgvEngine> {
    const parsedSgv = (await SGVParser.init(queryEngine, pod)).parse();
    return new SgvEngine(queryEngine, pod, parsedSgv);
  }

  /**
   * Executes an update query while following the storage guidance of the pod.
   * @param query - the SPARQL update query
   * @param dryRun - whether to only compute the result, without altering the pod
   * @returns the URIs of the resulting resources
   */
  public async performOperation(query: string, dryRun: boolean): Promise<string[]> {
    return await parseOperation(this.queryEngine, this.parsedSgv, query).handleOperation(dryRun);
  }
}
