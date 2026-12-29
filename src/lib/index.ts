import {QueryEngine} from '@comunica/query-sparql-file';
import {OperationHandler} from './Operations/OperationHandler';
import {parseOperation} from './Operations/OperationParser';
import {SGVParser} from './sgv/SGVParser';
// import fs from 'fs';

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

// async function main(focusPod: string, queryFile: string) {
//   const engine = new QueryEngine();
//   const sgvEngine = await SgvEngine.init(engine, focusPod);
//   const query = await fs.promises.readFile(queryFile, 'utf8');
//   await sgvEngine.performOperation(query);
// }

// const printError = (e: Error) => console.error(e);
// const focusPod = '${podBaseUrl}pods/00000000000000000096/';

// main(focusPod, './queries/INSERT_whole_post.sparql').catch(printError);
// main(focusPod, './queries/DELINS_id.sparql').catch(printError);

// main(focusPod, './queries/INSERT_append_tag.sparql').catch(printError);
// main(focusPod, './queries/INSERT_illegal_append_id.sparql').catch(printError);
// main(focusPod, './queries/DELETE_data_tag.sparql').catch(printError);
// main(focusPod, './queries/DELETE_illegal_remove_id.sparql').catch(printError);

// main(focusPod, './queries/DELETE_tags.sparql').catch(printError);
// main(focusPod, './queries/INSERT_append_tag.sparql').catch(printError);
// main(focusPod, './queries/INSERT_where_tag.sparql').catch(printError);
// main(focusPod, './queries/DELETE_where_complete.sparql').catch(printError);
// main(focusPod, './queries/DELETE_data_complete.sparql').catch(printError);
