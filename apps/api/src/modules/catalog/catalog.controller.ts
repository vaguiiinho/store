import { Controller, Get, NotFoundException, Param } from "@nestjs/common";
import { Public } from "../auth/presentation/decorators";
import { GetProductBySlugUseCase } from "./application/get-product-by-slug.use-case";
import { ListActiveProductsUseCase } from "./application/list-active-products.use-case";
import { toPublicProductOutput } from "./application/public-product.output";
import { ListCategoriesUseCase } from "./application/list-categories.use-case";

function serializeCategory(category: { id: string; name: string; slug: string }) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug
  };
}

@Public()
@Controller()
export class CatalogController {
  constructor(
    private readonly listActiveProductsUseCase: ListActiveProductsUseCase,
    private readonly getProductBySlugUseCase: GetProductBySlugUseCase,
    private readonly listCategoriesUseCase: ListCategoriesUseCase
  ) {}

  @Get("products")
  async listProducts() {
    const products = await this.listActiveProductsUseCase.execute();

    return products.map(toPublicProductOutput);
  }

  @Get("products/:slug")
  async getProduct(@Param("slug") slug: string) {
    const product = await this.getProductBySlugUseCase.execute(slug);

    if (!product || !product.active) {
      throw new NotFoundException("Produto nao encontrado.");
    }

    return toPublicProductOutput(product);
  }

  @Get("categories")
  async listCategories() {
    const categories = await this.listCategoriesUseCase.execute(true);

    return categories.map(serializeCategory);
  }
}
