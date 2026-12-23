export const cases = [
	{
		id: 'spanish_demo',
		language: /^es(?:-|$)/,
		turns: [
			['Hola, quiero una cena italiana baja en carbohidratos. Dame dos opciones.', 'discover'],
			['¿Puedes comparar el tiempo de cocción de las dos opciones?', 'compare'],
			['¿Tienes algo más rápido? Que siga siendo italiano y con pocos carbohidratos.', 'discover'],
			[
				'De las nuevas opciones, prefiero las que llevan pollo. Dame una o dos alternativas con pollo.',
				'discover',
			],
			['Elijo la primera opción. Dame la receta completa.', 'finalize'],
		],
		finalImage: true,
	},
	{
		id: 'english_nutrition_and_time',
		language: /^en(?:-|$)/,
		turns: [
			['I want two easy lemon chicken dinner ideas.', 'discover'],
			['Which of the first two has fewer grams of carbs per serving?', 'compare'],
			['Can you find a similar dish with a stated total time of 15 minutes or less?', 'discover'],
		],
		timeCap: 15,
	},
	{
		id: 'portuguese_retrieval',
		language: /^pt(?:-|$)/,
		turns: [
			['Me sugira duas receitas de peixe para o jantar.', 'discover'],
			['Agora prefiro um prato parecido com o primeiro, com limão e sem arroz.', 'discover'],
		],
	},
];
