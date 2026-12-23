import type * as RDF from '@rdfjs/types';
import {RdfStore} from 'rdf-stores';
import SHACLValidator from 'rdf-validate-shacl';
import {getPrunedStore} from '../../helpers/Helpers';

export enum ResourceDescriptionType {
    shacl = 'SHACL',
    shex = 'SHEX',
}

export interface RawResourceDescriptionSHACL {
    type: ResourceDescriptionType.shacl;
    description: RDF.DatasetCore;
}

/**
 * @deprecated
 */
export interface RawResourceDescriptionSHEX {
    type: ResourceDescriptionType.shex;
}

export abstract class ResourceDescription {
    public abstract type: ResourceDescriptionType;

    /**
     * Checks whether a resource matches this description.
     * @param resourceStore - the description of the resource
     * @param baseResource - the URI of the resource within the store
     * @returns whether the resource matches
     */
    public async resourceMatchesDescription(resourceStore: RdfStore, baseResource: RDF.NamedNode): Promise<boolean> {
        throw new Error(`Resource description of type ${this.type} is deprecated.
        We can not check if ${resourceStore.getQuads().toString()} on base ${baseResource.value} matches the description.`);
    }
}

export class ResourceDescriptionSHACL extends ResourceDescription implements RawResourceDescriptionSHACL {
    public type = ResourceDescriptionType.shacl as const;
    public description: RDF.DatasetCore;

    public constructor(sgvStore: RdfStore, private shaclShape: RDF.Term) {
        super();
        this.description = getPrunedStore(sgvStore, shaclShape).asDataset();
    }

    public override async resourceMatchesDescription(resourceStore: RdfStore, baseResource: RDF.NamedNode): Promise<boolean> {
        const report = await new SHACLValidator(this.description)
            .validateNode(resourceStore.asDataset(), baseResource, this.shaclShape);
        return report.conforms;
    }
}

/**
 * @deprecated
 */
export class ResourceDescriptionSHEX extends ResourceDescription implements RawResourceDescriptionSHEX {
    public type = ResourceDescriptionType.shex as const;
}
